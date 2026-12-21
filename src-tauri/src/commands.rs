use encoding_rs::{BIG5, GB18030, UTF_16LE, WINDOWS_1252};
use serde::Serialize;
use std::fs;
use std::io;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::ipc::Response;
use tauri::Manager;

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

/// 文本 → 目标编码字节;第二个返回值为「有字符无法表示、已被替换符替代」
fn encode_text(text: &str, encoding: &str) -> Result<(Vec<u8>, bool), String> {
    match encoding {
        "utf-8" => Ok((text.as_bytes().to_vec(), false)),
        "utf-8-bom" => {
            let mut b = Vec::with_capacity(text.len() + 3);
            b.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            b.extend_from_slice(text.as_bytes());
            Ok((b, false))
        }
        "utf-16le" => {
            let (cow, _, had) = UTF_16LE.encode(text);
            let mut b = Vec::with_capacity(cow.len() + 2);
            b.extend_from_slice(&[0xFF, 0xFE]); // UTF-16LE BOM,便于系统记事本识别
            b.extend_from_slice(&cow);
            Ok((b, had))
        }
        "gb18030" => {
            let (cow, _, had) = GB18030.encode(text);
            Ok((cow.into_owned(), had))
        }
        "big5" => {
            let (cow, _, had) = BIG5.encode(text);
            Ok((cow.into_owned(), had))
        }
        "latin1" => {
            let (cow, _, had) = WINDOWS_1252.encode(text);
            Ok((cow.into_owned(), had))
        }
        other => Err(format!("未知编码:{}", other)),
    }
}

/// 原子写:同目录临时文件 → fsync → rename 覆盖。
/// 直接 fs::write 目标文件时,写一半崩溃会把原文件毁成半截。
fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let dir = path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or_else(|| Path::new("."));
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "litedit".into());
    let tmp = dir.join(format!(".{}.{}.tmp", name, std::process::id()));
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    // Windows 下 fs::rename 走 MOVEFILE_REPLACE_EXISTING,可覆盖已存在的文件
    match fs::rename(&tmp, path) {
        Ok(()) => Ok(()),
        Err(e) => {
            let _ = fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// 按 UTF-8 / UTF-8 BOM / GB18030 / Big5 / UTF-16LE / Latin-1 编码写入文本
#[tauri::command]
pub fn write_text(path: String, text: String, encoding: String) -> Result<(u64, bool), String> {
    let (bytes, had_errors) = encode_text(&text, &encoding)?;
    let n = bytes.len() as u64;
    write_atomic(Path::new(&path), &bytes).map_err(ioerr)?;
    Ok((n, had_errors))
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
    // explorer 只接受 "/select,<路径>" 这一个参数;路径不加引号时,含空格的文件名会被截断
    if Path::new(&p).is_dir() {
        std::process::Command::new("explorer")
            .arg(&p)
            .spawn()
            .map_err(ioerr)?;
    } else {
        std::process::Command::new("explorer")
            .arg(format!("/select,\"{}\"", p))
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

// ── 会话与草稿(app_data_dir/session.json) ────────────────
// 早期版本把草稿塞在 localStorage 里:会撞 5MB 配额,且未保存内容明文留在 WebView 配置目录。
// 现在改存应用数据目录下的单个 JSON 文件,前端首次启动会自动迁移旧数据。
fn session_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(ioerr)?;
    Ok(dir.join("session.json"))
}

#[tauri::command]
pub fn read_session(app: tauri::AppHandle) -> Result<Option<String>, String> {
    match fs::read_to_string(session_file(&app)?) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(ioerr(e)),
    }
}

#[tauri::command]
pub fn write_session(app: tauri::AppHandle, text: String) -> Result<(), String> {
    write_atomic(&session_file(&app)?, text.as_bytes()).map_err(ioerr)
}

#[tauri::command]
pub fn app_version(app: tauri::AppHandle) -> String {
    format!(
        "LiteEdit v{}(Tauri {})",
        app.package_info().version,
        tauri::VERSION
    )
}
