use encoding_rs::{BIG5, GB18030, UTF_16LE, WINDOWS_1252};
use serde::Serialize;
use std::fs;
use std::io;
use std::path::PathBuf;
use tauri::ipc::Response;

fn ioerr(e: io::Error) -> String {
    e.to_string()
}

/// 规范化路径:绝对化并去掉 Windows canonicalize 的 `\\?\` 前缀
pub fn normalize_path(p: &str) -> String {
    let pb = PathBuf::from(p);
    let canon = fs::canonicalize(&pb).unwrap_or(pb);
    let s = canon.to_string_lossy().into_owned();
    s.strip_prefix(r"\\?\").map(str::to_string).unwrap_or(s)
}

#[derive(Serialize)]
pub struct StatInfo {
    pub mtime_ms: u64,
    pub size: u64,
}

/// 读取原始字节(走二进制 IPC 通道,前端用 TextDecoder 按编码解码)
#[tauri::command]
pub fn read_file(path: String) -> Result<Response, String> {
    let bytes = fs::read(&path).map_err(ioerr)?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub fn stat_file(path: String) -> Result<StatInfo, String> {
    let meta = fs::metadata(&path).map_err(ioerr)?;
    let mtime_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Ok(StatInfo { mtime_ms, size: meta.len() })
}

/// 按 UTF-8 / UTF-8 BOM / GB18030 / Big5 / UTF-16LE / Latin-1 编码写入文本
/// backup=true 时,若目标文件已存在,先备份一份 `<path>.bak`
#[tauri::command]
pub fn write_text(
    path: String,
    text: String,
    encoding: String,
    backup: Option<bool>,
) -> Result<(u64, bool), String> {
    if backup.unwrap_or(false) {
        let p = std::path::Path::new(&path);
        if p.is_file() {
            let mut bak = path.clone();
            bak.push_str(".bak");
            let _ = fs::copy(&path, &bak);
        }
    }
    let (bytes, had_err): (Vec<u8>, bool) = match encoding.as_str() {
        "utf-8" => (text.into_bytes(), false),
        "utf-8-bom" => {
            let mut b = vec![0xEF, 0xBB, 0xBF];
            b.extend_from_slice(text.as_bytes());
            (b, false)
        }
        "utf-16le" => {
            let (cow, _, had) = UTF_16LE.encode(&text);
            let mut b = vec![0xFF, 0xFE]; // UTF-16LE BOM,便于系统记事本识别
            b.extend_from_slice(&cow);
            (b, had)
        }
        "gb18030" => {
            let (cow, _, had) = GB18030.encode(&text);
            (cow.into_owned(), had)
        }
        "big5" => {
            let (cow, _, had) = BIG5.encode(&text);
            (cow.into_owned(), had)
        }
        "latin1" => {
            let (cow, _, had) = WINDOWS_1252.encode(&text);
            (cow.into_owned(), had)
        }
        _ => return Err(format!("未知编码:{}", encoding)),
    };
    let n = bytes.len() as u64;
    fs::write(&path, &bytes).map_err(ioerr)?;
    Ok((n, had_err))
}

#[derive(Serialize)]
pub struct DirEntryInfo {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[tauri::command]
pub fn read_dir(path: String) -> Result<Vec<DirEntryInfo>, String> {
    let mut out = Vec::new();
    for entry in fs::read_dir(&path).map_err(ioerr)? {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };
        let name = entry.file_name().to_string_lossy().into_owned();
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        out.push(DirEntryInfo {
            path: entry.path().to_string_lossy().into_owned(),
            name,
            is_dir,
        });
    }
    Ok(out)
}

#[tauri::command]
pub fn create_file(path: String) -> Result<(), String> {
    if std::path::Path::new(&path).exists() {
        return Err("文件已存在".into());
    }
    fs::write(&path, b"").map_err(ioerr)
}

#[tauri::command]
pub fn create_dir(path: String) -> Result<(), String> {
    fs::create_dir_all(&path).map_err(ioerr)
}

#[tauri::command]
pub fn rename_entry(from: String, to: String) -> Result<(), String> {
    if std::path::Path::new(&to).exists() {
        return Err("目标已存在".into());
    }
    fs::rename(&from, &to).map_err(ioerr)
}

/// 删除到系统回收站
#[tauri::command]
pub fn trash_delete(path: String) -> Result<(), String> {
    trash::delete(&path).map_err(|e| e.to_string())
}

/// 在资源管理器中显示(文件则选中,目录则打开)
#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    let p = path.replace('/', "\\");
    if std::path::Path::new(&p).is_dir() {
        std::process::Command::new("explorer").arg(&p).spawn().map_err(ioerr)?;
    } else {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", p))
            .spawn()
            .map_err(ioerr)?;
    }
    Ok(())
}

/// 启动参数里传入的文件(文件关联双击打开)
#[tauri::command]
pub fn get_cli_files() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|a| std::path::Path::new(a).is_file())
                .map(|a| normalize_path(a.as_str()))
        .collect()
}

#[derive(Serialize)]
pub struct CmdOutput {
    pub code: i32,
    pub stdout: String,
    pub stderr: String,
}

/// 运行外部用户工具命令(Windows 走 cmd /C,捕获输出并限制超时与大小)
#[tauri::command]
pub fn run_shell_cmd(cmd: String, cwd: Option<String>) -> Result<CmdOutput, String> {
    use std::io::Read;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    let mut c = if cfg!(target_os = "windows") {
        let mut c = Command::new("cmd");
        c.args(["/C", &cmd]);
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            c.creation_flags(CREATE_NO_WINDOW);
        }
        c
    } else {
        let mut c = Command::new("sh");
        c.args(["-c", &cmd]);
        c
    };
    if let Some(dir) = cwd.filter(|d| !d.is_empty() && std::path::Path::new(d).is_dir()) {
        c.current_dir(dir);
    }
    c.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = c.spawn().map_err(ioerr)?;

    // 后台线程排空 stdout/stderr 防管道写满阻塞
    let out_pipe = child.stdout.take();
    let err_pipe = child.stderr.take();
    let h_out = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut p) = out_pipe {
            let _ = p.by_ref().take(512 * 1024).read_to_end(&mut buf);
        }
        buf
    });
    let h_err = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(mut p) = err_pipe {
            let _ = p.by_ref().take(256 * 1024).read_to_end(&mut buf);
        }
        buf
    });

    let deadline = Instant::now() + Duration::from_secs(15);
    let status = loop {
        match child.try_wait().map_err(ioerr)? {
            Some(st) => break st,
            None if Instant::now() >= deadline => {
                let _ = child.kill();
                break child.wait().map_err(ioerr)?;
            }
            None => std::thread::sleep(Duration::from_millis(30)),
        }
    };
    let out_bytes = h_out.join().unwrap_or_default();
    let err_bytes = h_err.join().unwrap_or_default();
    let decode = |b: &[u8]| {
        if let Ok(s) = std::str::from_utf8(b) {
            s.to_string()
        } else {
            let (cow, _, _) = GB18030.decode(b);
            cow.into_owned()
        }
    };
    Ok(CmdOutput {
        code: status.code().unwrap_or(-1),
        stdout: decode(&out_bytes),
        stderr: decode(&err_bytes),
    })
}

#[tauri::command]
pub fn app_version(app: tauri::AppHandle) -> String {
    format!(
        "LiteEdit v{}(Tauri {})",
        app.package_info().version,
        tauri::VERSION
    )
}
