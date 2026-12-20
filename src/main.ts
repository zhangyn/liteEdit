import './styles.css'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { message } from '@tauri-apps/plugin-dialog'
import { undo, redo, deleteLine, moveLineUp, moveLineDown } from '@codemirror/commands'
import { gotoLine, openSearchPanel, findNext, findPrevious, selectNextOccurrence, selectSelectionMatches } from '@codemirror/search'
import { createView, applyTabCompartments, hooks, duplicateLine, openLineBelow, openLineAbove, toggleBookmark, gotoBookmark } from './editor'
import { store, settings, saveSettings, activeTab, isTabReadOnly, type IndentStyle } from './state'
import { ipc } from './ipc'
import {
  activate, closeTab, confirmQuit, cycleTab, initTabs, newFile, openPath, openFileDialog,
  reloadWithEncoding, saveActive, saveAll, saveTab, dirname, syncRecentsMenu, isDirty, toggleTabLock,
} from './tabs'
import { clearRecents, getRecents } from './recents'
import { setTabJumpHook } from './cursor-history'
import { applyTool } from './tools'
import { codecActions } from './codecs'
import { initFindInFiles, openFindInFilesDialog, exportFindResults } from './findinfiles'
import { initToolbar, applyToolbarVisible, refreshToolbarStates } from './toolbar'
import { initTheme, toggleTheme } from './theme'
import { openDiffDialog, computeDiff } from './diff'
import { openFilterDialog, filterLines } from './filter'
import {
  actionMyBatisRestore, jsonEscapeText, jsonUnescapeText, jsonSortKeysText,
  convertCaseInEditor, tableToMarkdown, tableToJson, splitSelectionToCursors,
} from './devtools'
import { openQuickOpen, fuzzyScore } from './quickopen'
import { openShortcutsHelp } from './shortcuts-help'
import { refreshOutlineNow } from './outline'
import { openRegexTester } from './regex-tester'
import { exportHighlightedHtml, renderHighlightedHtml } from './export-html'
import { buildPrintContent, cleanupPrintStage, executePrint, openPrintDialog } from './print'
import { initExtTools, openExtToolsDialog, runUserCommand } from './exttools'
import { closeSplit, initSplit, openSplit, syncSplitOnActivate, toggleSplit } from './split'
import { exportConfig, importConfig } from './config-io'

/** 全局快捷键兜底表(原生菜单加速键失效时也能用;同一动作 120ms 内去重防双触发) */
const KEY_ACTIONS: Record<string, string> = {
  'Ctrl+n': 'new_file', 'Ctrl+o': 'open_file', 'Ctrl+p': 'quick_open',
  'Ctrl+s': 'save', 'Ctrl+Shift+s': 'save_as', 'Ctrl+Alt+s': 'save_all', 'Ctrl+Shift+p': 'print_doc',
  'Ctrl+w': 'close_tab', 'Ctrl+F4': 'close_tab', 'Ctrl+Tab': 'next_tab', 'Ctrl+Shift+Tab': 'prev_tab',
  'Ctrl+z': 'undo', 'Ctrl+y': 'redo',
  'Ctrl+f': 'find', 'Ctrl+h': 'replace', 'F3': 'find_next', 'Shift+F3': 'find_prev',
  'Ctrl+Shift+f': 'find_in_files', 'F1': 'shortcuts_help',
  'Ctrl+g': 'goto', 'Ctrl+d': 'duplicate_line', 'Ctrl+Shift+k': 'delete_line',
  'Ctrl+Alt+ArrowUp': 'move_line_up', 'Ctrl+Alt+ArrowDown': 'move_line_down',
  'Ctrl+Alt+d': 'select_next_occurrence', 'Ctrl+Shift+l': 'select_all_occurrences',
  'Ctrl+Enter': 'open_line_below', 'Ctrl+Shift+Enter': 'open_line_above',
  'Ctrl+Shift+u': 'to_upper', 'Ctrl+u': 'to_lower', 'Ctrl+;': 'insert_datetime',
  'Ctrl+Alt+w': 'toggle_wrap', 'Ctrl+Alt+p': 'toggle_always_on_top', 'Ctrl+Alt+l': 'filter_lines',
  'Ctrl+Alt+r': 'toggle_tab_lock',
  'Ctrl+b': 'toggle_sidebar', 'Ctrl+Alt+v': 'toggle_preview',
  'Ctrl+Alt+t': 'toggle_theme', 'Ctrl+=': 'zoom_in', 'Ctrl+-': 'zoom_out', 'Ctrl+0': 'zoom_reset',
  'Ctrl+1': 'list_single', 'Ctrl+2': 'list_double', 'Ctrl+3': 'list_none', 'Ctrl+4': 'list_restore',
  'Ctrl+5': 'json_format', 'Ctrl+6': 'json_minify', 'Ctrl+7': 'sql_format', 'Ctrl+8': 'sql_minify',
  'Ctrl+m': 'toggle_menubar',
}
import { initStatusbar, refreshStatus } from './statusbar'
import { initSidebar, applySidebarVisible, setRoot, renderTree } from './sidebar'
import { initPreview, refreshPreview, previewHintFor } from './preview'
import { restoreSession } from './session'
import { startWatch } from './watch'
import { toast } from './toast'
import { showPopup } from './popup'
import { ENC_LABELS } from './encoding'
import type { EncName } from './state'

const el = (id: string) => document.getElementById(id)!

// ── 全局设置应用到界面 ──────────────────────────────────
// 切换只作用于当前视图;后台标签在下次 activate 时由 applyTabCompartments 统一挂载
function applyWrapToAll(on: boolean) {
  settings.wrap = on
  const t = activeTab()
  if (t) applyTabCompartments(store.view!, t)
}

function applyWhitespaceToAll(on: boolean) {
  settings.whitespace = on
  const t = activeTab()
  if (t) applyTabCompartments(store.view!, t)
}

function syncMenuChecks() {
  void ipc.setMenuChecks({
    wrap: settings.wrap,
    whitespace: settings.whitespace,
    sidebar: settings.sidebar,
    preview: settings.preview,
    toolbar: settings.toolbar,
    tab_bottom: settings.tabsBottom,
    menu_hidden: settings.menuHidden,
    always_on_top: settings.alwaysOnTop,
    tab_locked: !!activeTab()?.locked,
    backup_on_save: settings.backupOnSave,
    auto_save_blur: settings.autoSaveOnBlur,
    split_editor: settings.splitEditor,
  })
}

function applyAllSettingsLive() {
  initTheme()
  applyFontSize(settings.fontSize)
  applyFont(settings.fontFamily, settings.lineHeight)
  applyToolbarVisible(settings.toolbar)
  applySidebarVisible(settings.sidebar)
  applyWrapToAll(settings.wrap)
  applyWhitespaceToAll(settings.whitespace)
  document.body.dataset.tabs = settings.tabsBottom ? 'bottom' : 'top'
  applyMenuHidden(settings.menuHidden)
  void ipc.setAlwaysOnTop(settings.alwaysOnTop)
  if (settings.splitEditor) openSplit()
  else closeSplit(false)
  const t = activeTab()
  if (t) applyTabCompartments(store.view!, t)
  refreshToolbarStates()
  syncMenuChecks()
}

function applyFontSize(n: number) {
  settings.fontSize = Math.max(10, Math.min(28, n))
  document.documentElement.style.setProperty('--ed-font-size', settings.fontSize + 'px')
  saveSettings()
}

/** 菜单栏显隐:原生菜单 + 工具栏按钮态 + 查看菜单勾选状态(隐藏后可点工具栏"菜单"或按 Ctrl+M 呼回) */
function applyMenuHidden(hidden: boolean) {
  settings.menuHidden = hidden
  saveSettings()
  void ipc.setMenuVisible(!hidden)
  refreshToolbarStates()
  syncMenuChecks()
}

/** 选区(或光标处单词)大小写转换 */
function changeCase(upper: boolean): boolean {
  const view = store.view!
  const changes: { from: number; to: number; insert: string }[] = []
  for (const r of view.state.selection.ranges) {
    if (!r.empty) {
      const text = view.state.doc.sliceString(r.from, r.to)
      changes.push({ from: r.from, to: r.to, insert: upper ? text.toUpperCase() : text.toLowerCase() })
    } else {
      const w = view.state.wordAt(r.head)
      if (w) {
        const text = view.state.doc.sliceString(w.from, w.to)
        changes.push({ from: w.from, to: w.to, insert: upper ? text.toUpperCase() : text.toLowerCase() })
      }
    }
  }
  if (!changes.length) return false
  view.dispatch({ changes })
  return true
}

/** 插入当前日期时间 yyyy-MM-dd HH:mm:ss */
function insertDatetime(): boolean {
  const view = store.view!
  const d = new Date()
  const p = (x: number) => String(x).padStart(2, '0')
  const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
  view.dispatch(view.state.replaceSelection(stamp))
  return true
}

/** 字体设置对话框(等宽字体 + 行距) */
function openFontDialog() {
  const layer = document.getElementById('modal-layer')!
  layer.innerHTML = ''
  const mask = document.createElement('div')
  mask.className = 'modal-mask'
  const box = document.createElement('div')
  box.className = 'modal-box'
  const FONTS = ['Consolas', 'Cascadia Mono', 'Courier New', 'JetBrains Mono', 'SimSun', 'Microsoft YaHei']
  const LHS = [1.2, 1.4, 1.55, 1.8]
  box.innerHTML = `
    <div class="modal-msg">字体设置(编辑器)</div>
    <div style="margin-bottom:8px">
      <div style="font-size:12px;color:var(--fg-dim);margin-bottom:4px">等宽字体</div>
      <select id="font-sel" style="width:100%;padding:6px 8px;font:inherit;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);outline:none">
        ${FONTS.map((f) => `<option value="${f}"${f === settings.fontFamily ? ' selected' : ''}>${f}</option>`).join('')}
      </select>
    </div>
    <div style="margin-bottom:14px">
      <div style="font-size:12px;color:var(--fg-dim);margin-bottom:4px">行距</div>
      <select id="lh-sel" style="width:100%;padding:6px 8px;font:inherit;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);outline:none">
        ${LHS.map((l) => `<option value="${l}"${l === settings.lineHeight ? ' selected' : ''}>${l}</option>`).join('')}
      </select>
    </div>
    <div class="modal-btns">
      <button id="font-cancel">取消</button>
      <button id="font-ok" class="primary">确定</button>
    </div>`
  mask.appendChild(box)
  layer.appendChild(mask)
  layer.classList.add('visible')
  const close = () => {
    document.removeEventListener('keydown', onEsc, true)
    layer.classList.remove('visible')
    layer.innerHTML = ''
  }
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }
  document.addEventListener('keydown', onEsc, true)
  box.querySelector('#font-cancel')!.addEventListener('click', close)
  box.querySelector('#font-ok')!.addEventListener('click', () => {
    const family = (box.querySelector('#font-sel') as HTMLSelectElement).value
    const lh = Number((box.querySelector('#lh-sel') as HTMLSelectElement).value)
    applyFont(family, lh)
    close()
  })
}

function applyFont(family: string, lineHeight: number) {
  settings.fontFamily = family
  settings.lineHeight = lineHeight
  saveSettings()
  document.documentElement.style.setProperty('--font-mono', `'${family}', 'Cascadia Mono', monospace`)
  document.documentElement.style.setProperty('--ed-line-height', String(lineHeight))
}

/** 缩进设置对话框(Tab / 2 空格 / 4 空格) */
function openIndentDialog() {
  const layer = document.getElementById('modal-layer')!
  layer.innerHTML = ''
  const mask = document.createElement('div')
  mask.className = 'modal-mask'
  const box = document.createElement('div')
  box.className = 'modal-box'
  const OPTS: { v: IndentStyle; label: string }[] = [
    { v: 'tab', label: 'Tab (\\t)' },
    { v: '2', label: '2 个空格' },
    { v: '4', label: '4 个空格' },
  ]
  box.innerHTML = `
    <div class="modal-msg">缩进设置</div>
    <div style="margin-bottom:14px">
      <select id="indent-sel" style="width:100%;padding:6px 8px;font:inherit;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);outline:none">
        ${OPTS.map((o) => `<option value="${o.v}"${o.v === settings.indentStyle ? ' selected' : ''}>${o.label}</option>`).join('')}
      </select>
    </div>
    <div class="modal-btns">
      <button id="indent-cancel">取消</button>
      <button id="indent-ok" class="primary">确定</button>
    </div>`
  mask.appendChild(box)
  layer.appendChild(mask)
  layer.classList.add('visible')
  const close = () => {
    document.removeEventListener('keydown', onEsc, true)
    layer.classList.remove('visible')
    layer.innerHTML = ''
  }
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }
  document.addEventListener('keydown', onEsc, true)
  box.querySelector('#indent-cancel')!.addEventListener('click', close)
  box.querySelector('#indent-ok')!.addEventListener('click', () => {
    settings.indentStyle = (box.querySelector('#indent-sel') as HTMLSelectElement).value as IndentStyle
    saveSettings()
    const t = activeTab()
    if (t) applyTabCompartments(store.view!, t)
    close()
  })
}

// ── 菜单动作分发 ────────────────────────────────────────
async function dispatchAction(id: string) {
  const view = store.view
  if (!view) return
  if (id.startsWith('recent:')) {
    const idx = Number(id.slice(7))
    const p = getRecents()[idx]
    if (p) await openThenFollow(p)
    else toast('最近记录不存在或已清空')
    return
  }
  switch (id) {
    case 'clear_recents':
      clearRecents()
      syncRecentsMenu()
      toast('已清空最近文件列表')
      break
    case 'new_file':
      newFile()
      break
    case 'open_file':
      await openFileDialog()
      break
    case 'quick_open':
      await openQuickOpen()
      break
    case 'shortcuts_help':
      openShortcutsHelp()
      break
    case 'save':
      await saveActive()
      break
    case 'save_as':
      await saveActive(true)
      break
    case 'save_all':
      await saveAll()
      break
    case 'print_doc':
      openPrintDialog()
      break
    case 'close_tab':
      if (activeTab()) await closeTab(activeTab()!.id)
      break
    case 'quit':
      if (await confirmQuit()) getCurrentWindow().destroy()
      break
    case 'undo':
      if (!isTabReadOnly(activeTab())) undo(view)
      else if (activeTab()?.locked) toast('当前标签已锁定只读，请先解锁')
      break
    case 'redo':
      if (!isTabReadOnly(activeTab())) redo(view)
      else if (activeTab()?.locked) toast('当前标签已锁定只读，请先解锁')
      break
    case 'duplicate_line':
      if (!isTabReadOnly(activeTab())) duplicateLine(view)
      else if (activeTab()?.locked) toast('当前标签已锁定只读，请先解锁')
      break
    case 'delete_line':
      if (!isTabReadOnly(activeTab())) deleteLine(view)
      else if (activeTab()?.locked) toast('当前标签已锁定只读，请先解锁')
      break
    case 'next_tab':
      cycleTab(1)
      break
    case 'prev_tab':
      cycleTab(-1)
      break
    case 'move_line_up':
      if (!isTabReadOnly(activeTab())) moveLineUp(view)
      else if (activeTab()?.locked) toast('当前标签已锁定只读，请先解锁')
      break
    case 'move_line_down':
      if (!isTabReadOnly(activeTab())) moveLineDown(view)
      else if (activeTab()?.locked) toast('当前标签已锁定只读，请先解锁')
      break
    case 'open_line_below':
      if (!isTabReadOnly(activeTab())) openLineBelow(view)
      else if (activeTab()?.locked) toast('当前标签已锁定只读，请先解锁')
      break
    case 'open_line_above':
      if (!isTabReadOnly(activeTab())) openLineAbove(view)
      else if (activeTab()?.locked) toast('当前标签已锁定只读，请先解锁')
      break
    case 'to_upper':
      if (!isTabReadOnly(activeTab())) changeCase(true)
      else if (activeTab()?.locked) toast('当前标签已锁定只读，请先解锁')
      break
    case 'to_lower':
      if (!isTabReadOnly(activeTab())) changeCase(false)
      else if (activeTab()?.locked) toast('当前标签已锁定只读，请先解锁')
      break
    case 'case_camel':
      convertCaseInEditor('camel')
      break
    case 'case_pascal':
      convertCaseInEditor('pascal')
      break
    case 'case_snake':
      convertCaseInEditor('snake')
      break
    case 'case_kebab':
      convertCaseInEditor('kebab')
      break
    case 'case_const':
      convertCaseInEditor('const')
      break
    case 'split_selection_cursors':
      splitSelectionToCursors()
      break
    case 'insert_datetime':
      if (!isTabReadOnly(activeTab())) insertDatetime()
      else if (activeTab()?.locked) toast('当前标签已锁定只读，请先解锁')
      break
    case 'toggle_bookmark':
      if (!activeTab()?.hex) toggleBookmark(view)
      break
    case 'next_bookmark':
      if (!activeTab()?.hex) gotoBookmark(view, 1)
      break
    case 'prev_bookmark':
      if (!activeTab()?.hex) gotoBookmark(view, -1)
      break
    case 'find':
    case 'replace':
      if (!activeTab()?.hex) openSearchPanel(view)
      break
    case 'find_in_files':
      openFindInFilesDialog()
      break
    case 'find_next':
      if (!activeTab()?.hex) findNext(view)
      break
    case 'find_prev':
      if (!activeTab()?.hex) findPrevious(view)
      break
    case 'goto':
      if (!activeTab()?.hex) gotoLine(view)
      break
    case 'toggle_wrap':
      settings.wrap = !settings.wrap
      saveSettings()
      applyWrapToAll(settings.wrap)
      refreshToolbarStates()
      syncMenuChecks()
      break
    case 'toggle_dup':
      settings.dupHighlight = !settings.dupHighlight
      saveSettings()
      if (activeTab() && !activeTab()!.hex) applyTabCompartments(view, activeTab()!)
      refreshToolbarStates()
      break
    case 'toggle_whitespace':
      settings.whitespace = !settings.whitespace
      saveSettings()
      applyWhitespaceToAll(settings.whitespace)
      syncMenuChecks()
      break
    case 'toggle_sidebar':
      settings.sidebar = !settings.sidebar
      saveSettings()
      applySidebarVisible(settings.sidebar)
      syncMenuChecks()
      break
    case 'toggle_preview':
      settings.preview = !settings.preview
      saveSettings()
      refreshPreview()
      previewHintFor(activeTab()?.name ?? '')
      syncMenuChecks()
      break
    case 'toggle_toolbar':
      settings.toolbar = !settings.toolbar
      saveSettings()
      applyToolbarVisible(settings.toolbar)
      syncMenuChecks()
      break
    case 'toggle_tabs_bottom':
      settings.tabsBottom = !settings.tabsBottom
      saveSettings()
      document.body.dataset.tabs = settings.tabsBottom ? 'bottom' : 'top'
      syncMenuChecks()
      break
    case 'toggle_menubar':
      applyMenuHidden(!settings.menuHidden)
      break
    case 'select_next_occurrence':
      if (!activeTab()?.hex) selectNextOccurrence(view)
      break
    case 'select_all_occurrences':
      if (!activeTab()?.hex) selectSelectionMatches(view)
      break
    case 'font_settings':
      openFontDialog()
      break
    case 'indent_settings':
      openIndentDialog()
      break
    case 'filter_lines':
      openFilterDialog()
      break
    case 'diff_open':
      openDiffDialog()
      break
    case 'toggle_always_on_top':
      settings.alwaysOnTop = !settings.alwaysOnTop
      saveSettings()
      void ipc.setAlwaysOnTop(settings.alwaysOnTop)
      refreshToolbarStates()
      syncMenuChecks()
      break
    case 'toggle_tab_lock': {
      const t = activeTab()
      if (t) toggleTabLock(t)
      else toast('请先打开一个文件')
      break
    }
    case 'toggle_split':
      toggleSplit()
      syncMenuChecks()
      break
    case 'toggle_backup_on_save':
      settings.backupOnSave = !settings.backupOnSave
      saveSettings()
      syncMenuChecks()
      toast(settings.backupOnSave ? '已开启保存时备份 .bak' : '已关闭保存时备份 .bak')
      break
    case 'toggle_auto_save_blur':
      settings.autoSaveOnBlur = !settings.autoSaveOnBlur
      saveSettings()
      syncMenuChecks()
      toast(settings.autoSaveOnBlur ? '已开启失焦自动保存' : '已关闭失焦自动保存')
      break
    case 'zoom_in':
      applyFontSize(settings.fontSize + 1)
      break
    case 'zoom_out':
      applyFontSize(settings.fontSize - 1)
      break
    case 'zoom_reset':
      applyFontSize(14)
      break
    case 'toggle_theme':
      toggleTheme()
      break
    case 'json_format':
    case 'json_minify':
    case 'sql_format':
    case 'sql_minify':
    case 'list_single':
    case 'list_double':
    case 'list_none':
    case 'list_restore':
    case 'sort_asc':
    case 'sort_desc':
    case 'sort_unique':
    case 'trim_trailing':
    case 'tab_to_spaces':
    case 'spaces_to_tab':
      await applyTool(id)
      break
    case 'json_escape':
    case 'json_unescape':
    case 'json_sort_keys':
    case 'table_to_md':
    case 'table_to_json':
    case 'sql_mybatis_restore':
    case 'regex_tester':
    case 'export_html':
    case 'copy_rich_html':
    case 'ext_tools':
    case 'export_config':
    case 'import_config':
      await runDevTool(id)
      break
    case 'about':
      void message(await ipc.appVersion(), {
        title: '关于 LiteEdit',
        kind: 'info',
      })
      break
    default:
      if (codecActions[id]) {
        void codecActions[id]()
      }
      break
  }
}

async function runDevTool(id: string) {
  const view = store.view
  const tab = activeTab()
  if (!view || !tab) return
  if (id === 'regex_tester') { openRegexTester(); return }
  if (id === 'ext_tools') { openExtToolsDialog(); return }
  if (id === 'sql_mybatis_restore') { actionMyBatisRestore(); return }
  if (id === 'export_html') { await exportHighlightedHtml(false); return }
  if (id === 'copy_rich_html') { await exportHighlightedHtml(true); return }
  if (id === 'export_config') { await exportConfig(); return }
  if (id === 'import_config') { await importConfig(applyAllSettingsLive); return }
  if (tab.hex) { toast('十六进制查看为只读'); return }
  if (isTabReadOnly(tab)) { toast(tab.locked ? '当前标签已锁定只读，请先解锁' : '只读模式不可编辑'); return }
  const sel = view.state.selection.main
  const from = sel.empty ? 0 : Math.min(sel.from, sel.to)
  const to = sel.empty ? view.state.doc.length : Math.max(sel.from, sel.to)
  const text = view.state.doc.sliceString(from, to)
  if (!text.trim()) { toast('内容为空'); return }
  try {
    let out = text
    if (id === 'json_escape') out = jsonEscapeText(text)
    else if (id === 'json_unescape') out = jsonUnescapeText(text)
    else if (id === 'json_sort_keys') out = jsonSortKeysText(text)
    else if (id === 'table_to_md') out = tableToMarkdown(text)
    else if (id === 'table_to_json') out = tableToJson(text)
    if (out !== text) view.dispatch({ changes: { from, to, insert: out } })
    view.focus()
  } catch (e) {
    toast(`转换失败:${e instanceof Error ? e.message : e}`)
  }
}

async function openThenFollow(path: string) {
  await openPath(path)
  const t = store.tabs.find((x) => x.path === path)
  if (t?.path && settings.sidebar) await setRoot(dirname(t.path))
}

// ── 以编码重新打开(状态栏触发) ─────────────────────────
function reloadAsPrompt() {
  const t = activeTab()
  if (!t) return
  if (!t.path) {
    toast('未保存的文件没有磁盘编码,保存时选择即可')
    return
  }
  showPopup(
    window.innerWidth / 2 - 110,
    window.innerHeight / 2 - 130,
    (Object.keys(ENC_LABELS) as EncName[]).map((e) => ({
      label: `以 ${ENC_LABELS[e]} 重新打开`,
      action: () => void reloadWithEncoding(t, e),
    })),
  )
}

// ── 启动 ────────────────────────────────────────────────
async function boot() {
  initTheme()
  applyFontSize(settings.fontSize)
  initTabs()
  initSplit()
  initExtTools()

  // 侧栏「文件 | 大纲」页签切换
  const sbFiles = el('sb-tab-files')
  const sbOutline = el('sb-tab-outline')
  const filetreeEl = el('filetree')
  const outlineEl = el('outline-pane')
  const showSidebarTab = (mode: 'files' | 'outline') => {
    sbFiles.classList.toggle('active', mode === 'files')
    sbOutline.classList.toggle('active', mode === 'outline')
    filetreeEl.classList.toggle('hidden', mode !== 'files')
    outlineEl.classList.toggle('hidden', mode !== 'outline')
    if (mode === 'outline') refreshOutlineNow()
  }
  sbFiles.addEventListener('click', () => showSidebarTab('files'))
  sbOutline.addEventListener('click', () => showSidebarTab('outline'))

  store.view = createView(el('editor-host'))

  // Ctrl+滚轮 缩放字体(preventDefault 阻止 WebView2 页面缩放)
  window.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      applyFontSize(settings.fontSize + (e.deltaY < 0 ? 1 : -1))
    },
    { passive: false },
  )

  // 选中变化:刷新状态栏(光标历史已改由 CM StateField 按标签维护)
  hooks.onSelChanged = () => {
    refreshStatus()
  }

  const INPUT_SKIP_ACTIONS = new Set([
    'undo', 'redo', 'duplicate_line', 'delete_line',
    'move_line_up', 'move_line_down', 'open_line_below', 'open_line_above',
    'to_upper', 'to_lower', 'insert_datetime', 'select_next_occurrence',
  ])

  // 快捷键兜底:原生菜单加速键未拦截的按键在此处理
  // (已 preventDefault 的事件说明编辑器键位表处理过,跳过)
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return
    if (document.querySelector('#modal-layer.visible')) return
    const parts: string[] = []
    if (e.ctrlKey) parts.push('Ctrl')
    if (e.altKey) parts.push('Alt')
    if (e.shiftKey) parts.push('Shift')
    parts.push(e.key.length === 1 ? e.key.toLowerCase() : e.key)
    const id = KEY_ACTIONS[parts.join('+')]
    if (!id) return
    const target = e.target as HTMLElement | null
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') && !target.closest('.cm-editor')) {
      if (INPUT_SKIP_ACTIONS.has(id)) return
    }
    e.preventDefault()
    e.stopPropagation()
    void dispatchAction(id)
  })

  initStatusbar(reloadAsPrompt)
  initPreview()
  initFindInFiles()
  initSidebar()
  applySidebarVisible(settings.sidebar)
  initToolbar((id) => void dispatchAction(id))
  applyToolbarVisible(settings.toolbar)
  refreshToolbarStates()
  document.body.dataset.tabs = settings.tabsBottom ? 'bottom' : 'top'
  void renderTree()
  refreshStatus()

  // 原生菜单事件
  await listen<string>('menu://action', (e) => void dispatchAction(e.payload))

  // 二次启动转发来的文件
  await listen<string[]>('open://files', (e) => {
    for (const p of e.payload) void openThenFollow(p)
  })

  // 拖放打开
  await getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type === 'drop') {
      for (const p of event.payload.paths) void openThenFollow(p)
    }
  })

  // 跨标签跳转历史回调(Alt+←/→ 与查找结果跳转回退)
  setTabJumpHook((tabId, pos) => {
    if (tabId < 0) return activeTab()?.id ?? -1
    const t = store.tabs.find((x) => x.id === tabId)
    if (!t || !store.view) return -1
    activate(t.id)
    if (!t.hex) {
      const p = Math.max(0, Math.min(pos, store.view.state.doc.length))
      store.view.dispatch({ selection: { anchor: p }, scrollIntoView: true })
      store.view.focus()
    }
    return t.id
  })

  // 失焦自动保存(仅保存有磁盘路径、非只读/未锁定且已修改的标签)
  let blurSaving = false
  window.addEventListener('blur', () => {
    if (!settings.autoSaveOnBlur || blurSaving) return
    const targets = store.tabs.filter((t) => t.path && !isTabReadOnly(t) && isDirty(t))
    if (!targets.length) return
    blurSaving = true
    void (async () => {
      try {
        for (const t of targets) await saveTab(t)
      } finally {
        blurSaving = false
      }
    })()
  })

  // 关闭窗口前确认
  getCurrentWindow().onCloseRequested(async (e) => {
    e.preventDefault()
    if (await confirmQuit()) getCurrentWindow().destroy()
  })

  // 状态栏"以编码重新打开" / 菜单勾选同步
  window.addEventListener('litedit:reload-as', reloadAsPrompt)
  window.addEventListener('litedit:sync-menu-checks', () => syncMenuChecks())
  window.addEventListener('litedit:sync-menu', () => {
    applySidebarVisible(settings.sidebar)
    syncMenuChecks()
  })
  // Ctrl+M / Ctrl+Alt+\ (CM 键位表经自定义事件转发)
  window.addEventListener('litedit:toggle-menubar', () => applyMenuHidden(!settings.menuHidden))
  window.addEventListener('litedit:toggle-split', () => {
    toggleSplit()
    syncMenuChecks()
  })

  // 会话恢复 + 命令行文件
  const restored = await restoreSession()
  let cli: string[] = []
  try {
    cli = await ipc.cliFiles()
  } catch { /* ignore */ }
  for (const p of cli) await openPath(p, { silent: true })
  if (cli.length && settings.sidebar) await setRoot(dirname(cli[0]))

  if (!restored && cli.length === 0) newFile('未命名 1.txt')

  // 菜单栏、置顶与分屏偏好
  if (settings.menuHidden) void ipc.setMenuVisible(false)
  if (settings.alwaysOnTop) void ipc.setAlwaysOnTop(true)
  if (settings.splitEditor && activeTab() && !activeTab()!.hex) {
    openSplit()
    syncSplitOnActivate()
  }

  // 字体与行距偏好
  document.documentElement.style.setProperty('--font-mono', `'${settings.fontFamily}', 'Cascadia Mono', monospace`)
  document.documentElement.style.setProperty('--ed-line-height', String(settings.lineHeight))

  syncMenuChecks()
  startWatch()
  store.view.focus()
}

void boot().catch((e) => {
  document.body.innerHTML = `<pre style="padding:20px;color:#c00;user-select:text">启动失败:${e}</pre>`
})

// 调试/自动化测试钩子(体积极小,便于 E2E 验证与排障)
;(window as unknown as Record<string, unknown>).__litedit = {
  view: () => store.view,
  store,
  applyTool,
  computeDiff,
  filterLines,
  fuzzyScore,
  renderHighlightedHtml,
  openDiffDialog,
  openFilterDialog,
  openPrintDialog,
  executePrint,
  buildPrintContent,
  cleanupPrintStage,
  toggleTabLock,
  runUserCommand,
  dispatch: (id: string) => dispatchAction(id),
  openPath: (p: string) => openPath(p),
  findExport: (p?: string) => exportFindResults(p),
}
