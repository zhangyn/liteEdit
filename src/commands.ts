/**
 * 命令元数据表:只描述「有哪些动作、叫什么、快捷键是什么」。
 * 真正的执行统一由 main.ts 的 dispatchAction(id) 负责,这里不重复实现。
 */
export interface CommandSpec {
  id: string
  label: string
  keys?: string
  group: string
}

export const COMMANDS: CommandSpec[] = [
  // ── 文件 ──────────────────────────────────────────────
  { id: 'new_file', label: '新建文件', keys: 'Ctrl+N', group: '文件' },
  { id: 'open_file', label: '打开文件…', keys: 'Ctrl+O', group: '文件' },
  { id: 'save', label: '保存', keys: 'Ctrl+S', group: '文件' },
  { id: 'save_as', label: '另存为…', keys: 'Ctrl+Shift+S', group: '文件' },
  { id: 'save_all', label: '全部保存', keys: 'Ctrl+Alt+S', group: '文件' },
  { id: 'close_tab', label: '关闭标签', keys: 'Ctrl+W', group: '文件' },
  { id: 'quit', label: '退出', keys: 'Alt+F4', group: '文件' },

  // ── 编辑 ──────────────────────────────────────────────
  { id: 'undo', label: '撤销', keys: 'Ctrl+Z', group: '编辑' },
  { id: 'redo', label: '重做', keys: 'Ctrl+Y', group: '编辑' },
  { id: 'duplicate_line', label: '重复当前行', keys: 'Ctrl+D', group: '编辑' },
  { id: 'delete_line', label: '删除当前行', keys: 'Ctrl+Shift+K', group: '编辑' },
  { id: 'move_line_up', label: '上移行', keys: 'Ctrl+Alt+↑', group: '编辑' },
  { id: 'move_line_down', label: '下移行', keys: 'Ctrl+Alt+↓', group: '编辑' },
  { id: 'open_line_below', label: '在下方插入行', keys: 'Ctrl+Enter', group: '编辑' },
  { id: 'open_line_above', label: '在上方插入行', keys: 'Ctrl+Shift+Enter', group: '编辑' },
  { id: 'to_upper', label: '转换为大写', keys: 'Ctrl+Shift+U', group: '编辑' },
  { id: 'to_lower', label: '转换为小写', keys: 'Ctrl+U', group: '编辑' },
  { id: 'insert_datetime', label: '插入日期时间', keys: 'Ctrl+;', group: '编辑' },
  { id: 'select_next_occurrence', label: '选中下一个相同词(多光标)', keys: 'Ctrl+Alt+D', group: '编辑' },
  { id: 'toggle_bookmark', label: '切换书签', keys: 'Ctrl+F2', group: '编辑' },
  { id: 'next_bookmark', label: '下一个书签', keys: 'F2', group: '编辑' },
  { id: 'prev_bookmark', label: '上一个书签', keys: 'Shift+F2', group: '编辑' },
  { id: 'font_settings', label: '字体设置…', group: '编辑' },

  // ── 搜索 ──────────────────────────────────────────────
  { id: 'find', label: '查找…', keys: 'Ctrl+F', group: '搜索' },
  { id: 'replace', label: '替换…', keys: 'Ctrl+H', group: '搜索' },
  { id: 'find_next', label: '查找下一个', keys: 'F3', group: '搜索' },
  { id: 'find_prev', label: '查找上一个', keys: 'Shift+F3', group: '搜索' },
  { id: 'goto', label: '转到行…', keys: 'Ctrl+G', group: '搜索' },
  { id: 'find_in_files', label: '在文件中查找…', keys: 'Ctrl+Shift+F', group: '搜索' },

  // ── 视图 ──────────────────────────────────────────────
  { id: 'command_palette', label: '命令面板', keys: 'Ctrl+Shift+P', group: '视图' },
  { id: 'diff_tabs', label: '对比两个标签(diff)', keys: 'Ctrl+Shift+D', group: '视图' },
  { id: 'toggle_wrap', label: '自动换行', keys: 'Ctrl+Alt+W', group: '视图' },
  { id: 'toggle_whitespace', label: '显示空白符', group: '视图' },
  { id: 'toggle_toolbar', label: '工具栏', group: '视图' },
  { id: 'toggle_sidebar', label: '文件树侧栏', keys: 'Ctrl+B', group: '视图' },
  { id: 'toggle_preview', label: '预览分栏', keys: 'Ctrl+Alt+V', group: '视图' },
  { id: 'toggle_tabs_bottom', label: '页签在下方', group: '视图' },
  { id: 'toggle_menubar', label: '显示/隐藏菜单栏', keys: 'Ctrl+M', group: '视图' },
  { id: 'zoom_in', label: '字号增大', keys: 'Ctrl+=', group: '视图' },
  { id: 'zoom_out', label: '字号减小', keys: 'Ctrl+-', group: '视图' },
  { id: 'zoom_reset', label: '字号重置', keys: 'Ctrl+0', group: '视图' },
  { id: 'toggle_theme', label: '切换深浅主题', keys: 'Ctrl+Alt+T', group: '视图' },

  // ── 工具 ──────────────────────────────────────────────
  { id: 'toggle_dup', label: '高亮重复行', group: '工具' },
  { id: 'list_single', label: '合并为列表(单引号)', keys: 'Ctrl+1', group: '工具' },
  { id: 'list_double', label: '合并为列表(双引号)', keys: 'Ctrl+2', group: '工具' },
  { id: 'list_none', label: '合并为列表(不加引号)', keys: 'Ctrl+3', group: '工具' },
  { id: 'list_restore', label: '列表还原(拆分为多行)', keys: 'Ctrl+4', group: '工具' },
  { id: 'json_format', label: 'JSON 格式化', keys: 'Ctrl+5', group: '工具' },
  { id: 'json_minify', label: 'JSON 压缩', keys: 'Ctrl+6', group: '工具' },
  { id: 'sql_format', label: 'SQL 格式化', keys: 'Ctrl+7', group: '工具' },
  { id: 'sql_minify', label: 'SQL 压缩', keys: 'Ctrl+8', group: '工具' },
  { id: 'sort_asc', label: '行排序(升序)', group: '工具' },
  { id: 'sort_desc', label: '行排序(降序)', group: '工具' },
  { id: 'sort_unique', label: '删除重复行', group: '工具' },

  // ── 编码 ──────────────────────────────────────────────
  { id: 'codec_ts_to_date', label: '时间戳 → 日期时间', group: '编码' },
  { id: 'codec_date_to_ts', label: '日期时间 → 时间戳', group: '编码' },
  { id: 'codec_b64_encode', label: 'Base64 编码', group: '编码' },
  { id: 'codec_b64_decode', label: 'Base64 解码', group: '编码' },
  { id: 'codec_url_encode', label: 'URL 编码', group: '编码' },
  { id: 'codec_url_decode', label: 'URL 解码', group: '编码' },

  // ── 帮助 ──────────────────────────────────────────────
  { id: 'about', label: '关于 LiteEdit', group: '帮助' },
]
