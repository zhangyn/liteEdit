use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu, SubmenuBuilder};
use tauri::Manager;

const MAX_RECENTS: usize = 15;

/// 菜单句柄与可勾选/动态菜单项,供前端同步勾选状态、显隐菜单栏与最近文件列表
pub struct MenuState {
    pub menu: Menu<tauri::Wry>,
    pub wrap: CheckMenuItem<tauri::Wry>,
    pub whitespace: CheckMenuItem<tauri::Wry>,
    pub sidebar: CheckMenuItem<tauri::Wry>,
    pub preview: CheckMenuItem<tauri::Wry>,
    pub toolbar: CheckMenuItem<tauri::Wry>,
    pub tab_bottom: CheckMenuItem<tauri::Wry>,
    pub menu_hidden: CheckMenuItem<tauri::Wry>,
    pub always_on_top: CheckMenuItem<tauri::Wry>,
    pub tab_locked: CheckMenuItem<tauri::Wry>,
    pub backup_on_save: CheckMenuItem<tauri::Wry>,
    pub auto_save_blur: CheckMenuItem<tauri::Wry>,
    pub split_editor: CheckMenuItem<tauri::Wry>,
    pub recent_sub: Submenu<tauri::Wry>,
    pub recent_items: Vec<MenuItem<tauri::Wry>>,
    pub recent_sep: PredefinedMenuItem<tauri::Wry>,
    pub recent_clear: MenuItem<tauri::Wry>,
    pub recent_empty: MenuItem<tauri::Wry>,
}

fn short_recent_label(path: &str) -> String {
    let chars: Vec<char> = path.chars().collect();
    if chars.len() <= 60 {
        return path.to_string();
    }
    let head: String = chars[..18].iter().collect();
    let tail: String = chars[chars.len() - 38..].iter().collect();
    format!("{}…{}", head, tail)
}

/// 事件统一 emit "menu://action" 给前端分发
pub fn build(app: &tauri::AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    // ── 文件 ──────────────────────────────────────────────
    let mut recent_items = Vec::with_capacity(MAX_RECENTS);
    let recent_sub = SubmenuBuilder::new(app, "最近打开的文件").build()?;
    for i in 0..MAX_RECENTS {
        let it = MenuItem::with_id(app, format!("recent:{}", i), "", false, None::<&str>)?;
        recent_items.push(it);
    }
    let recent_sep = PredefinedMenuItem::separator(app)?;
    let recent_clear = MenuItem::with_id(app, "clear_recents", "清空最近列表", true, None::<&str>)?;
    let recent_empty = MenuItem::with_id(app, "recent_empty", "(暂无记录)", false, None::<&str>)?;
    recent_sub.append(&recent_empty)?;

    let file = SubmenuBuilder::new(app, "文件")
        .item(&MenuItem::with_id(app, "new_file", "新建", true, Some("Ctrl+N"))?)
        .item(&MenuItem::with_id(app, "open_file", "打开…", true, Some("Ctrl+O"))?)
        .separator()
        .item(&MenuItem::with_id(app, "save", "保存", true, Some("Ctrl+S"))?)
        .item(&MenuItem::with_id(app, "save_as", "另存为…", true, Some("Ctrl+Shift+S"))?)
        .item(&MenuItem::with_id(app, "save_all", "全部保存", true, Some("Ctrl+Alt+S"))?)
        .separator()
        .item(&MenuItem::with_id(app, "print_doc", "打印 / 导出 PDF…", true, Some("Ctrl+Shift+P"))?)
        .separator()
        .item(&MenuItem::with_id(app, "close_tab", "关闭标签", true, Some("Ctrl+W"))?)
        .separator()
        .item(&recent_sub)
        .separator()
        .item(&MenuItem::with_id(app, "quit", "退出", true, Some("Alt+F4"))?)
        .build()?;

    // ── 编辑 ──────────────────────────────────────────────
    // 剪切/复制/粘贴走系统预定义项(作用于焦点控件,IME 友好);
    // 撤销/重做在 Windows 无预定义实现,分发给前端 CodeMirror 处理
    let edit = SubmenuBuilder::new(app, "编辑")
        .item(&MenuItem::with_id(app, "undo", "撤销", true, Some("Ctrl+Z"))?)
        .item(&MenuItem::with_id(app, "redo", "重做", true, Some("Ctrl+Y"))?)
        .separator()
        .cut()
        .copy()
        .paste()
        .separator()
        .item(&PredefinedMenuItem::select_all(app, Some("全选"))?)
        .separator()
        .item(&MenuItem::with_id(app, "duplicate_line", "重复当前行", true, Some("Ctrl+D"))?)
        .item(&MenuItem::with_id(app, "delete_line", "删除当前行", true, Some("Ctrl+Shift+K"))?)
        .separator()
        .item(&MenuItem::with_id(app, "move_line_up", "上移行  Ctrl+Alt+↑", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "move_line_down", "下移行  Ctrl+Alt+↓", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "open_line_below", "在下方插入行  Ctrl+Enter", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "open_line_above", "在上方插入行  Ctrl+Shift+Enter", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "to_upper", "转换为大写  Ctrl+Shift+U", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "to_lower", "转换为小写  Ctrl+U", true, None::<&str>)?)
        .item(&{
            SubmenuBuilder::new(app, "命名风格转换")
                .item(&MenuItem::with_id(app, "case_camel", "camelCase (小驼峰)", true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "case_pascal", "PascalCase (大驼峰)", true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "case_snake", "snake_case (下划线)", true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "case_kebab", "kebab-case (短横线)", true, None::<&str>)?)
                .item(&MenuItem::with_id(app, "case_const", "CONSTANT_CASE (常量)", true, None::<&str>)?)
                .build()?
        })
        .item(&MenuItem::with_id(app, "split_selection_cursors", "选区拆分为行末多光标", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "insert_datetime", "插入日期时间  Ctrl+;", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "select_next_occurrence", "选中下一个相同词  Ctrl+Alt+D", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "select_all_occurrences", "全选所有相同词  Ctrl+Shift+L", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "toggle_bookmark", "切换书签  Ctrl+F2", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "next_bookmark", "下一个书签  F2", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "prev_bookmark", "上一个书签  Shift+F2", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "font_settings", "字体设置…", true, None::<&str>)?)
        .build()?;

    // ── 搜索 ──────────────────────────────────────────────
    let search = SubmenuBuilder::new(app, "搜索")
        .item(&MenuItem::with_id(app, "find", "查找…", true, Some("Ctrl+F"))?)
        .item(&MenuItem::with_id(app, "replace", "替换…", true, Some("Ctrl+H"))?)
        .separator()
        .item(&MenuItem::with_id(app, "find_next", "查找下一个", true, Some("F3"))?)
        .item(&MenuItem::with_id(app, "find_prev", "查找上一个", true, Some("Shift+F3"))?)
        .separator()
        .item(&MenuItem::with_id(app, "goto", "转到行…", true, Some("Ctrl+G"))?)
        .separator()
        .item(&MenuItem::with_id(app, "find_in_files", "在文件中查找…  Ctrl+Shift+F", true, None::<&str>)?)
        .build()?;

    // ── 查看 ──────────────────────────────────────────────
    let wrap = CheckMenuItem::with_id(app, "toggle_wrap", "自动换行", true, false, Some("Ctrl+Alt+W"))?;
    let whitespace = CheckMenuItem::with_id(app, "toggle_whitespace", "显示空白符", true, false, None::<&str>)?;
    let sidebar = CheckMenuItem::with_id(app, "toggle_sidebar", "文件树侧栏", true, true, Some("Ctrl+B"))?;
    let preview = CheckMenuItem::with_id(app, "toggle_preview", "预览分栏", true, false, Some("Ctrl+Alt+V"))?;
    let toolbar = CheckMenuItem::with_id(app, "toggle_toolbar", "工具栏", true, true, None::<&str>)?;
    let tab_bottom = CheckMenuItem::with_id(app, "toggle_tabs_bottom", "页签在下方", true, false, None::<&str>)?;
    let menu_hidden = CheckMenuItem::with_id(app, "toggle_menubar", "隐藏菜单栏  Ctrl+M", true, false, None::<&str>)?;
    let always_on_top = CheckMenuItem::with_id(app, "toggle_always_on_top", "窗口置顶", true, false, Some("Ctrl+Alt+P"))?;
    let split_editor = CheckMenuItem::with_id(app, "toggle_split", "左右分屏", true, false, Some("Ctrl+Alt+Backslash"))?;
    let tab_locked = CheckMenuItem::with_id(app, "toggle_tab_lock", "只读锁定当前标签", true, false, Some("Ctrl+Alt+R"))?;
    let backup_on_save = CheckMenuItem::with_id(app, "toggle_backup_on_save", "保存时备份 .bak", true, false, None::<&str>)?;
    let auto_save_blur = CheckMenuItem::with_id(app, "toggle_auto_save_blur", "失焦自动保存", true, false, None::<&str>)?;
    let view = SubmenuBuilder::new(app, "查看")
        .item(&wrap)
        .item(&whitespace)
        .separator()
        .item(&toolbar)
        .item(&sidebar)
        .item(&preview)
        .item(&split_editor)
        .item(&always_on_top)
        .item(&tab_locked)
        .separator()
        .item(&tab_bottom)
        .item(&menu_hidden)
        .separator()
        .item(&backup_on_save)
        .item(&auto_save_blur)
        .separator()
        .item(&MenuItem::with_id(app, "font_settings", "字体设置…", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "indent_settings", "缩进设置…", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "zoom_in", "字号增大", true, Some("Ctrl+Equal"))?)
        .item(&MenuItem::with_id(app, "zoom_out", "字号减小", true, Some("Ctrl+Minus"))?)
        .item(&MenuItem::with_id(app, "zoom_reset", "字号重置", true, Some("Ctrl+Digit0"))?)
        .separator()
        .item(&MenuItem::with_id(app, "toggle_theme", "切换深浅主题", true, Some("Ctrl+Alt+T"))?)
        .build()?;

    // ── 工具 ──────────────────────────────────────────────
    let tools = SubmenuBuilder::new(app, "工具")
        .item(&MenuItem::with_id(app, "list_single", "合并为列表(单引号)  Ctrl+1", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "list_double", "合并为列表(双引号)  Ctrl+2", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "list_none", "合并为列表(不加引号)  Ctrl+3", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "list_restore", "列表还原(拆分为多行)  Ctrl+4", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "json_format", "JSON 格式化  Ctrl+5", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "json_minify", "JSON 压缩  Ctrl+6", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "json_escape", "JSON 字符串转义", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "json_unescape", "JSON 字符串反转义", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "json_sort_keys", "JSON 按 Key 字母排序", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "sql_format", "SQL 格式化  Ctrl+7", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "sql_minify", "SQL 压缩  Ctrl+8", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "sql_mybatis_restore", "MyBatis 日志还原 SQL", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "sort_asc", "行排序(升序)", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "sort_desc", "行排序(降序)", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "sort_unique", "删除重复行", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "trim_trailing", "去除行尾空格", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "tab_to_spaces", "Tab 转空格", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "spaces_to_tab", "行首空格转 Tab", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "table_to_md", "表格(CSV/TSV) → Markdown", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "table_to_json", "表格(CSV/TSV) → JSON 数组", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "filter_lines", "按行筛选(日志)…  Ctrl+Alt+L", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "diff_open", "双栏文本对比 (Diff)…", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "regex_tester", "正则表达式测试器…", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "ext_tools", "外部命令运行…", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "export_html", "导出为高亮 HTML…", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "copy_rich_html", "复制为高亮富文本", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "codec_ts_to_date", "时间戳 → 日期时间", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "codec_date_to_ts", "日期时间 → 时间戳", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "codec_color_convert", "颜色值 HEX ↔ RGB 互转", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "codec_b64_encode", "Base64 编码", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "codec_b64_decode", "Base64 解码", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "codec_url_encode", "URL 编码", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "codec_url_decode", "URL 解码", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "codec_unicode_escape", "Unicode / 中文 → \\uXXXX", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "codec_unicode_unescape", "\\uXXXX → 中文 / Unicode", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "codec_jwt_decode", "JWT 解码(新标签查看)", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "codec_hash", "计算 MD5 / SHA-256…", true, None::<&str>)?)
        .build()?;

    // ── 帮助 ──────────────────────────────────────────────
    let help = SubmenuBuilder::new(app, "帮助")
        .item(&MenuItem::with_id(app, "shortcuts_help", "快捷键速查表  F1", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "export_config", "导出配置…", true, None::<&str>)?)
        .item(&MenuItem::with_id(app, "import_config", "导入配置…", true, None::<&str>)?)
        .separator()
        .item(&MenuItem::with_id(app, "about", "关于 LiteEdit", true, None::<&str>)?)
        .build()?;

    let menu = Menu::with_items(app, &[&file, &edit, &search, &view, &tools, &help])?;

    app.manage(MenuState {
        menu: menu.clone(),
        wrap: wrap.clone(),
        whitespace: whitespace.clone(),
        sidebar: sidebar.clone(),
        preview: preview.clone(),
        toolbar: toolbar.clone(),
        tab_bottom: tab_bottom.clone(),
        menu_hidden: menu_hidden.clone(),
        always_on_top: always_on_top.clone(),
        tab_locked: tab_locked.clone(),
        backup_on_save: backup_on_save.clone(),
        auto_save_blur: auto_save_blur.clone(),
        split_editor: split_editor.clone(),
        recent_sub,
        recent_items,
        recent_sep,
        recent_clear,
        recent_empty,
    });

    Ok(menu)
}

/// 刷新"文件 → 最近打开的文件"子菜单项
pub fn update_recents(ms: &MenuState, files: &[String]) -> tauri::Result<()> {
    let sub = &ms.recent_sub;
    let _ = sub.remove(&ms.recent_empty);
    let _ = sub.remove(&ms.recent_sep);
    let _ = sub.remove(&ms.recent_clear);
    for it in &ms.recent_items {
        let _ = sub.remove(it);
    }
    if files.is_empty() {
        sub.append(&ms.recent_empty)?;
    } else {
        for (i, it) in ms.recent_items.iter().enumerate() {
            if let Some(p) = files.get(i) {
                it.set_text(short_recent_label(p))?;
                it.set_enabled(true)?;
                sub.append(it)?;
            } else {
                it.set_text("")?;
                it.set_enabled(false)?;
            }
        }
        sub.append(&ms.recent_sep)?;
        sub.append(&ms.recent_clear)?;
    }
    Ok(())
}