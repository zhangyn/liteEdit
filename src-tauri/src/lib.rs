mod commands;
mod menu;

use tauri::{Emitter, Manager};

/// 恢复最小化并将窗口强制提到屏幕最前(绕过 Windows 前台锁,解决双击关联文件仍被遮挡/最小化问题)
fn bring_to_front(w: &tauri::WebviewWindow) {
    if w.is_minimized().unwrap_or(false) {
        let _ = w.unminimize();
    }
    let _ = w.show();
    let _ = w.set_focus();

    #[cfg(target_os = "windows")]
    if let Ok(hwnd) = w.hwnd() {
        use std::ffi::c_void;
        type HWND = *mut c_void;
        type DWORD = u32;
        type BOOL = i32;

        const SW_SHOW: i32 = 5;
        const SW_RESTORE: i32 = 9;
        const HWND_TOPMOST: HWND = -1isize as HWND;
        const HWND_NOTOPMOST: HWND = -2isize as HWND;
        const SWP_NOSIZE: u32 = 0x0001;
        const SWP_NOMOVE: u32 = 0x0002;
        const SWP_SHOWWINDOW: u32 = 0x0040;

        #[link(name = "user32")]
        unsafe extern "system" {
            fn IsIconic(hwnd: HWND) -> BOOL;
            fn ShowWindow(hwnd: HWND, cmd: i32) -> BOOL;
            fn GetForegroundWindow() -> HWND;
            fn GetWindowThreadProcessId(hwnd: HWND, pid: *mut DWORD) -> DWORD;
            fn GetCurrentThreadId() -> DWORD;
            fn AttachThreadInput(id_attach: DWORD, id_attach_to: DWORD, attach: BOOL) -> BOOL;
            fn BringWindowToTop(hwnd: HWND) -> BOOL;
            fn SetForegroundWindow(hwnd: HWND) -> BOOL;
            fn SetWindowPos(
                hwnd: HWND,
                after: HWND,
                x: i32,
                y: i32,
                cx: i32,
                cy: i32,
                flags: u32,
            ) -> BOOL;
            fn SwitchToThisWindow(hwnd: HWND, alt_tab: BOOL);
        }

        let raw = hwnd.0 as HWND;
        unsafe {
            let minimized = IsIconic(raw) != 0;
            if minimized {
                // SwitchToThisWindow 同步退出最小化并切前台,避免 SW_RESTORE 动画期间 SetForegroundWindow 被忽略
                SwitchToThisWindow(raw, 1);
                ShowWindow(raw, SW_RESTORE);
            } else {
                ShowWindow(raw, SW_SHOW);
            }
            let fg = GetForegroundWindow();
            let cur_tid = GetCurrentThreadId();
            let fg_tid = if !fg.is_null() {
                GetWindowThreadProcessId(fg, std::ptr::null_mut())
            } else {
                0
            };
            let attached =
                fg_tid != 0 && fg_tid != cur_tid && AttachThreadInput(cur_tid, fg_tid, 1) != 0;
            // 临时置顶再取消,确保从后台/最小化唤醒时一定浮到所有普通窗口最上方且不永久置顶
            SetWindowPos(raw, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
            SetWindowPos(
                raw,
                HWND_NOTOPMOST,
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
            );
            BringWindowToTop(raw);
            if SetForegroundWindow(raw) == 0 {
                SwitchToThisWindow(raw, 1);
            }
            if attached {
                AttachThreadInput(cur_tid, fg_tid, 0);
            }
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // single-instance 需最先注册:二次启动携带文件参数时,恢复并置顶原窗口再转发
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let files: Vec<String> = args
                .iter()
                .skip(1)
                .filter(|a| std::path::Path::new(a).is_file())
                .map(|a| commands::normalize_path(a))
                .collect();
            if let Some(w) = app.get_webview_window("main") {
                bring_to_front(&w);
                let _ = w.emit("open://files", &files);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            commands::read_file,
            commands::stat_file,
            commands::write_text,
            commands::read_dir,
            commands::create_file,
            commands::create_dir,
            commands::rename_entry,
            commands::trash_delete,
            commands::reveal_in_explorer,
            commands::get_cli_files,
            commands::run_shell_cmd,
            commands::app_version,
            set_menu_checks,
            set_menu_visible,
            set_recent_files,
            set_always_on_top,
        ])
        .setup(|app| {
            let m = menu::build(app.handle())?;
            app.set_menu(m)?;
            if let Some(w) = app.get_webview_window("main") {
                bring_to_front(&w);
            }
            Ok(())
        })
        .on_menu_event(|app, event| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.emit("menu://action", event.id().as_ref());
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// 前端同步"查看"菜单勾选状态(前端状态为唯一事实来源)
#[tauri::command]
fn set_menu_checks(
    app: tauri::AppHandle,
    wrap: bool,
    whitespace: bool,
    sidebar: bool,
    preview: bool,
    toolbar: bool,
    tab_bottom: bool,
    menu_hidden: bool,
    always_on_top: bool,
    tab_locked: bool,
    backup_on_save: bool,
    auto_save_blur: bool,
    split_editor: bool,
) -> Result<(), String> {
    use tauri::State;
    let ms: State<menu::MenuState> = app.state();
    ms.wrap.set_checked(wrap).map_err(|e| e.to_string())?;
    ms.whitespace.set_checked(whitespace).map_err(|e| e.to_string())?;
    ms.sidebar.set_checked(sidebar).map_err(|e| e.to_string())?;
    ms.preview.set_checked(preview).map_err(|e| e.to_string())?;
    ms.toolbar.set_checked(toolbar).map_err(|e| e.to_string())?;
    ms.tab_bottom.set_checked(tab_bottom).map_err(|e| e.to_string())?;
    ms.menu_hidden.set_checked(menu_hidden).map_err(|e| e.to_string())?;
    ms.always_on_top.set_checked(always_on_top).map_err(|e| e.to_string())?;
    ms.tab_locked.set_checked(tab_locked).map_err(|e| e.to_string())?;
    ms.backup_on_save.set_checked(backup_on_save).map_err(|e| e.to_string())?;
    ms.auto_save_blur.set_checked(auto_save_blur).map_err(|e| e.to_string())?;
    ms.split_editor.set_checked(split_editor).map_err(|e| e.to_string())?;
    Ok(())
}

/// 窗口置顶开关
#[tauri::command]
fn set_always_on_top(app: tauri::AppHandle, on: bool) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("main") {
        w.set_always_on_top(on).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 显示/隐藏原生菜单栏(隐藏后快捷键走前端兜底,Ctrl+M 呼回)
#[tauri::command]
fn set_menu_visible(app: tauri::AppHandle, visible: bool) -> Result<(), String> {
    use tauri::State;
    let ms: State<menu::MenuState> = app.state();
    if let Some(w) = app.get_webview_window("main") {
        if visible {
            w.set_menu(ms.menu.clone()).map_err(|e| e.to_string())?;
        } else {
            w.remove_menu().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// 同步"文件 → 最近打开的文件"原生子菜单
#[tauri::command]
fn set_recent_files(app: tauri::AppHandle, files: Vec<String>) -> Result<(), String> {
    use tauri::State;
    let ms: State<menu::MenuState> = app.state();
    menu::update_recents(&ms, &files).map_err(|e| e.to_string())
}
