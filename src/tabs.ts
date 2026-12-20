import { EditorState } from '@codemirror/state'
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { ipc } from './ipc'
import { decodeAs, detectEncoding, detectEol, looksBinary, normalizeEol } from './encoding'
import { langFor } from './langs'
import { baseExtensions, applyTabCompartments, hooks } from './editor'
import { clearCursorHistEffect } from './cursor-history'
import { activeTab, isTabReadOnly, settings, store, type EncName, type Tab } from './state'
import { addRecent, getRecents, removeRecent } from './recents'
import { refreshStatus } from './statusbar'
import { toast } from './toast'
import { choose3, confirm3, confirmModal } from './modal'
import { showPopup } from './popup'
import { refreshPreview } from './preview'
import { saveSession } from './session'
import { revealInSidebar, sidebarFollow } from './sidebar'
import { isNavigatingTab, pruneTabHistory, recordTabJump } from './cursor-history'
import { getRightDoc, notifyLeftDocChange, syncSplitLock, syncSplitOnActivate, syncSplitOnClose } from './split'
import { scheduleOutlineRefresh } from './outline'

export function syncRecentsMenu() {
  void ipc.setRecentFiles(getRecents()).catch(() => {})
}

let nextId = 1

const el = (id: string) => document.getElementById(id)!

export function basename(p: string): string {
  return p.replace(/^.*[\\/]/, '')
}

export function dirname(p: string): string {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  return i > 0 ? p.slice(0, i) : p
}

function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase()
}

const HEX_DISPLAY = 256 * 1024
const TAIL_BYTES = 2 * 1024 * 1024

function extractTailText(bytes: Uint8Array): string {
  const start = Math.max(0, bytes.length - TAIL_BYTES)
  const slice = bytes.subarray(start)
  const raw = new TextDecoder('utf-8', { fatal: false }).decode(slice)
  // 跳过截断处可能残缺的首行,从第一个完整行开始展示
  if (start > 0) {
    const nl = raw.indexOf('\n')
    if (nl >= 0 && nl < raw.length - 1) return raw.slice(nl + 1)
  }
  return raw
}

const LOCK_SVG =
  '<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path fill="currentColor" d="M5 7V5a3 3 0 0 1 6 0v2h1a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h1zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2z"/></svg>'

/** 切换标签的用户只读锁定状态(大文件尾部日志/十六进制固定只读,不允许解锁) */
export function toggleTabLock(t: Tab) {
  if (t.readOnly) {
    toast('尾部日志模式固定为只读，不可解锁')
    return
  }
  if (t.hex) {
    toast('十六进制模式固定为只读')
    return
  }
  t.locked = !t.locked
  if (t.id === store.activeId && store.view) applyTabCompartments(store.view, t)
  syncSplitLock(t)
  renderTabs()
  refreshStatus()
  window.dispatchEvent(new CustomEvent('litedit:sync-menu-checks'))
  saveSession()
  toast(t.locked ? '已锁定当前标签为只读' : '已解除只读锁定')
}

// ── 标签渲染 ────────────────────────────────────────────
export function renderTabs() {
  const box = el('tabs')
  box.innerHTML = ''
  for (const t of store.tabs) {
    const div = document.createElement('div')
    div.className = 'tab' + (t.id === store.activeId ? ' active' : '') + (t.dirty ? ' dirty' : '') + (t.locked || t.readOnly ? ' locked' : '')
    div.title = t.path ?? t.name
    if (t.locked || t.readOnly) {
      const lock = document.createElement('span')
      lock.className = 'tab-lock'
      lock.title = t.readOnly ? '固定只读' : '已锁定只读 (Ctrl+Alt+R 解除)'
      lock.innerHTML = LOCK_SVG
      div.appendChild(lock)
    }
    const name = document.createElement('span')
    name.className = 'tab-name'
    name.textContent = t.name
    const close = document.createElement('button')
    close.className = 'tab-close'
    close.textContent = '×'
    close.title = '关闭 (Ctrl+W)'
    // 必须在 mousedown 阶段处理:click 之前 activate() 会重建标签条,
    // 原按钮被移除后 click 事件永远不会再触发
    close.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return
      e.stopPropagation()
      e.preventDefault()
      void closeTab(t.id)
    })
    div.append(name, close)
    div.addEventListener('mousedown', (e) => {
      if (e.button === 1) {
        e.preventDefault()
        void closeTab(t.id)
      } else if (e.button === 0) {
        activate(t.id)
      }
    })
    div.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      const idx = store.tabs.indexOf(div === null ? t : t)
      const hasRight = idx >= 0 && idx < store.tabs.length - 1
      const hasClean = store.tabs.some((x) => !x.hex && !x.readOnly && !isDirty(x))
      showPopup(e.clientX, e.clientY, [
        { label: '关闭标签', action: () => void closeTab(t.id) },
        { label: '关闭其他', action: () => void closeOthers(t.id) },
        { label: '关闭右侧', disabled: !hasRight, action: () => void closeRight(t.id) },
        { label: '关闭未修改标签', disabled: !hasClean, action: () => void closeCleanTabs() },
        { label: '全部关闭', action: () => void closeAllTabs() },
        { sep: true },
        { label: '复制文件名', disabled: !t.path, action: () => t.path && void navigator.clipboard.writeText(t.name) },
        { label: '复制所在目录', disabled: !t.path, action: () => t.path && void navigator.clipboard.writeText(dirname(t.path)) },
        { label: '复制文件路径', disabled: !t.path, action: () => t.path && void navigator.clipboard.writeText(t.path) },
        { sep: true },
        {
          label: '在侧栏中定位',
          disabled: !t.path,
          action: () => {
            if (!t.path) return
            if (!settings.sidebar) {
              settings.sidebar = true
              window.dispatchEvent(new CustomEvent('litedit:sync-menu'))
            }
            void revealInSidebar(t.path)
          },
        },
        { label: '在资源管理器中显示', disabled: !t.path, action: () => t.path && void ipc.reveal(t.path) },
        { sep: true },
        {
          label: t.locked ? '解除只读锁定' : '锁定只读',
          disabled: !!t.readOnly || !!t.hex,
          action: () => toggleTabLock(t),
        },
      ])
    })
    box.appendChild(div)
  }
  el('empty-hint').classList.toggle('hidden', store.tabs.length > 0)
}

function updateTitle() {
  const t = activeTab()
  getCurrentWindow()
    .setTitle(t ? `${t.dirty ? '● ' : ''}${t.name} - LiteEdit` : 'LiteEdit')
    .catch(() => {})
}

// ── 状态构建(单视图 + 每标签 EditorState) ────────────────
function makeState(docText: string): EditorState {
  return EditorState.create({ doc: docText, extensions: baseExtensions() })
}

export function getDoc(t: Tab) {
  const right = getRightDoc(t.id)
  if (right) return right
  return t.id === store.activeId ? store.view!.state.doc : t.state.doc
}

export function isDirty(t: Tab): boolean {
  if (t.clean === null) return true
  return !getDoc(t).eq(t.clean)
}

// ── 打开 / 新建 ─────────────────────────────────────────
function addTab(t: Tab, activateNow = true) {
  store.tabs.push(t)
  if (activateNow) activate(t.id)
  else renderTabs()
  saveSession()
}

export function newFile(name?: string, content = ''): Tab {
  const n = store.tabs.filter((t) => !t.path).length + 1
  const st = makeState(content.replace(/\r\n?/g, '\n'))
  const t: Tab = {
    id: nextId++,
    path: null,
    name: name ?? `未命名 ${n}.txt`,
    state: st,
    scrollTop: 0,
    clean: st.doc,
    encoding: 'utf-8',
    eol: '\r\n',
    mtimeMs: 0,
    fileSize: content.length,
    langLabel: '纯文本',
    dirty: false,
  }
  addTab(t)
  void attachLang(t)
  return t
}

const BIG_FILE = 20 * 1024 * 1024

export async function openPath(path: string, opts: { silent?: boolean } = {}): Promise<Tab | null> {
  const existing = store.tabs.find((t) => samePath(t.path, path))
  if (existing) {
    activate(existing.id)
    return existing
  }
  let bytes: Uint8Array
  try {
    bytes = await ipc.readFile(path)
  } catch (e) {
    toast(`无法打开:${e}`)
    removeRecent(path)
    syncRecentsMenu()
    return null
  }
  // 二进制检测:BOM 之外的 0x00 字节视为二进制 → 十六进制只读查看
  const hasBom = (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) ||
    (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)
  const isBin = !hasBom && looksBinary(bytes)

  if (bytes.length > BIG_FILE && !opts.silent && !isBin) {
    const act = await choose3(
      `「${basename(path)}」超过 20MB(${(bytes.length / 1048576).toFixed(1)} MB)，完整打开可能较慢。`,
      { cancel: '取消', alt: '完整打开', ok: '仅尾部 2MB(日志模式)' },
    )
    if (act === 'cancel') return null
    if (act === 'ok') {
      const tailText = extractTailText(bytes).replace(/\r\n?/g, '\n')
      const st = makeState(tailText)
      const t: Tab = {
        id: nextId++,
        path,
        name: `${basename(path)} [尾部]`,
        state: st,
        scrollTop: 0,
        clean: st.doc,
        encoding: 'utf-8',
        eol: detectEol(tailText),
        mtimeMs: 0,
        fileSize: bytes.length,
        langLabel: '纯文本',
        readOnly: true,
        tailLoaded: true,
        dirty: false,
      }
      void ipc.statFile(path).then((r) => {
        t.mtimeMs = r.mtime_ms
      }).catch(() => {})
      addTab(t)
      addRecent(path)
      syncRecentsMenu()
      toast('已以尾部 2MB 只读日志模式打开')
      return t
    }
  }

  if (isBin) {
    if (!opts.silent) {
      const ok = await confirmModal(`「${basename(path)}」是二进制文件,以十六进制模式打开吗?`)
      if (!ok) return null
    }
    const st = makeState('')
    const t: Tab = {
      id: nextId++,
      path,
      name: basename(path),
      state: st,
      scrollTop: 0,
      clean: st.doc,
      encoding: 'latin1',
      eol: '\n',
      mtimeMs: 0,
      fileSize: bytes.length,
      langLabel: '二进制',
      hex: true,
      hexData: bytes.length > HEX_DISPLAY ? bytes.subarray(0, HEX_DISPLAY) : bytes,
      hexTruncated: bytes.length > HEX_DISPLAY,
      dirty: false,
    }
    void ipc.statFile(path).then((r) => {
      t.mtimeMs = r.mtime_ms
    }).catch(() => {})
    addTab(t)
    addRecent(path)
    syncRecentsMenu()
    return t
  }
  const { enc, text } = detectEncoding(bytes)
  const docText = text.replace(/\r\n?/g, '\n')
  const st = makeState(docText)
  const t: Tab = {
    id: nextId++,
    path,
    name: basename(path),
    state: st,
    scrollTop: 0,
    clean: st.doc,
    encoding: enc,
    eol: detectEol(text),
    mtimeMs: 0,
    fileSize: bytes.length,
    langLabel: '纯文本',
    dirty: false,
  }
  void ipc.statFile(path).then((r) => {
    t.mtimeMs = r.mtime_ms
  }).catch(() => {})
  addTab(t)
  addRecent(path)
  syncRecentsMenu()
  void attachLang(t)
  return t
}

export async function openFileDialog() {
  const p = await openDialog({
    multiple: false,
    title: '打开文件',
    filters: [{ name: '所有文件', extensions: ['*'] }],
  })
  if (typeof p === 'string') await openPath(p)
}

/** 异步加载语法包(不阻塞打开);挂载统一发生在激活时 */
async function attachLang(t: Tab) {
  if (t.hex) return
  const res = await langFor(t.name, t.fileSize || getDoc(t).length)
  if (t.hex) return
  t.langLabel = res?.label ?? '纯文本'
  t.langSupport = res?.support ?? null
  if (t.id === store.activeId) applyTabCompartments(store.view!, t)
  refreshStatus()
}

// ── 激活切换 ────────────────────────────────────────────
export function activate(id: number) {
  const prev = activeTab()
  const view = store.view!
  const same = prev?.id === id
  if (prev && !same) {
    if (!isNavigatingTab() && !prev.hex) {
      recordTabJump(prev.id, view.state.selection.main.head)
    }
    prev.state = view.state
    prev.scrollTop = view.scrollDOM.scrollTop
  }
  store.activeId = id
  const t = store.tabs.find((x) => x.id === id)
  if (!t) return
  if (same) {
    t.state = view.state
  } else {
    view.setState(t.state)
    // 语言/换行/空白符随激活标签统一挂载(后台标签不修改 state)
    applyTabCompartments(view, t)
    view.scrollDOM.scrollTop = t.scrollTop
  }
  // 二进制标签:切换到十六进制视图
  document.getElementById('editor-host')!.classList.toggle('hidden', !!t.hex)
  document.getElementById('hexview')!.classList.toggle('hidden', !t.hex)
  if (t.hex) renderHex(t)
  renderTabs()
  refreshStatus()
  updateTitle()
  sidebarFollow(t)
  refreshPreview()
  if (!t.hex) view.focus()
  syncSplitOnActivate()
  scheduleOutlineRefresh()
  window.dispatchEvent(new CustomEvent('litedit:sync-menu-checks'))
  saveSession()
}

/** 生成十六进制转储文本(超大文件截断显示) */
function renderHex(t: Tab) {
  const pre = document.getElementById('hexview-pre')!
  const bytes = t.hexData!
  const DISPLAY = HEX_DISPLAY
  const limit = Math.min(bytes.length, DISPLAY)
  const lines: string[] = []
  for (let off = 0; off < limit; off += 16) {
    const chunk = bytes.subarray(off, Math.min(off + 16, limit))
    let hex = ''
    let ascii = ''
    for (const b of chunk) {
      hex += b.toString(16).padStart(2, '0') + ' '
      ascii += b >= 32 && b < 127 ? String.fromCharCode(b) : '·'
    }
    lines.push(off.toString(16).padStart(8, '0') + '  ' + hex.padEnd(48) + ' |' + ascii + '|')
  }
  if (t.fileSize > DISPLAY) lines.push(`… 仅显示前 ${(DISPLAY / 1024) | 0} KB,共 ${t.fileSize} 字节`)
  pre.textContent = lines.join('\n')
}

/** 会话恢复:把未保存草稿回填到已打开的文件标签(保留磁盘快照 clean 以维持脏标记) */
export function restoreDraft(t: Tab, draftText: string) {
  if (t.hex) return
  const docText = draftText.replace(/\r\n?/g, '\n')
  if (t.id === store.activeId) {
    const view = store.view!
    if (view.state.doc.toString() === docText) return
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: docText },
      effects: clearCursorHistEffect.of(null),
    })
    t.state = view.state
    t.dirty = isDirty(t)
  } else {
    if (t.state.doc.toString() === docText) return
    t.state = t.state.update({
      changes: { from: 0, to: t.state.doc.length, insert: docText },
      effects: clearCursorHistEffect.of(null),
    }).state
    t.dirty = isDirty(t)
  }
}

/** 保存前拦截:十六进制模式只读 */
// ── 保存 ────────────────────────────────────────────────
export async function saveTab(t: Tab, as = false): Promise<boolean> {
  if (t.hex) {
    toast('十六进制查看为只读')
    return false
  }
  if (t.readOnly && !as) {
    toast('尾部日志只读模式不可直接覆盖原文件，请使用另存为')
    return false
  }
  if (t.locked && !as) {
    toast('当前标签已锁定只读，请先解锁再保存')
    return false
  }
  let path = t.path
  if (!path || as) {
    const p = await saveDialog({
      defaultPath: t.path ?? t.name,
      title: '另存为',
      filters: [{ name: '所有文件', extensions: ['*'] }],
    })
    if (!p) return false
    path = p
  }
  const oldName = t.name
  const savedDoc = getDoc(t)
  const text = normalizeEol(savedDoc.toString(), t.eol)
  let hadErr = false
  try {
    const [, had] = await ipc.writeText(path, text, t.encoding, settings.backupOnSave && !as)
    hadErr = had
  } catch (e) {
    toast(`保存失败:${e}`)
    return false
  }
  t.path = path
  t.name = basename(path)
  t.clean = savedDoc
  t.dirty = isDirty(t)
  if (!t.dirty) clearTimeout(dirtyTimer)
  try {
    const st = await ipc.statFile(path)
    t.mtimeMs = st.mtime_ms
    t.fileSize = st.size
  } catch { /* 刚写完的文件 stat 失败可忽略 */ }
  renderTabs()
  refreshStatus()
  updateTitle()
  addRecent(path)
  syncRecentsMenu()
  saveSession()
  sidebarFollow(t)
  if (t.name !== oldName) {
    void attachLang(t)
    refreshPreview()
  }
  if (hadErr) toast('部分字符无法用当前编码表示,已替换为近似字符')
  return true
}

export async function saveActive(as = false) {
  const t = activeTab()
  if (t) await saveTab(t, as)
}

export async function saveAll() {
  for (const t of [...store.tabs]) {
    if (!t.hex && !isTabReadOnly(t) && isDirty(t)) await saveTab(t)
  }
}

// ── 关闭 ────────────────────────────────────────────────
const closingIds = new Set<number>()

export async function closeTab(id: number, skipConfirm = false): Promise<boolean> {
  if (closingIds.has(id)) return false
  const t = store.tabs.find((x) => x.id === id)
  if (!t) return true
  closingIds.add(id)
  try {
    if (!t.hex && isDirty(t) && !skipConfirm) {
      const act = await confirm3(`${t.name} 有未保存的更改。`)
      if (act === 'cancel') return false
      if (act === 'save') {
        const ok = await saveTab(t)
        if (!ok) return false
      }
    }
    const idx = store.tabs.indexOf(t)
    if (idx < 0) return true
    store.tabs.splice(idx, 1)
    if (store.tabs.length === 0) {
      store.activeId = -1
      store.view!.setState(makeState(''))
      applyTabCompartments(store.view!, {})
      el('editor-host').classList.remove('hidden')
      el('hexview').classList.add('hidden')
      el('hexview-pre').textContent = ''
      sidebarFollow({ path: null } as Tab)
      renderTabs()
      refreshStatus()
      updateTitle()
      refreshPreview()
      saveSession()
      return true
    }
    if (store.activeId === id) {
      const next = store.tabs[Math.min(idx, store.tabs.length - 1)]
      store.activeId = -1
      activate(next.id)
    } else {
      renderTabs()
    }
    saveSession()
    pruneTabHistory(new Set(store.tabs.map((x) => x.id)))
    syncSplitOnClose(id)
    scheduleOutlineRefresh()
    return true
  } finally {
    closingIds.delete(id)
  }
}

async function closeOthers(keepId: number) {
  for (const t of [...store.tabs]) {
    if (t.id !== keepId && !(await closeTab(t.id))) break
  }
}

async function closeRight(anchorId: number) {
  const idx = store.tabs.findIndex((x) => x.id === anchorId)
  if (idx < 0) return
  for (const t of store.tabs.slice(idx + 1)) {
    if (!(await closeTab(t.id))) break
  }
}

async function closeCleanTabs() {
  for (const t of [...store.tabs]) {
    if (!t.hex && !isTabReadOnly(t) && !isDirty(t)) {
      await closeTab(t.id, true)
    }
  }
}

async function closeAllTabs() {
  for (const t of [...store.tabs]) {
    if (!(await closeTab(t.id))) break
  }
}

/** Ctrl+Tab / Ctrl+Shift+Tab:切换到下一个/上一个标签 */
export function cycleTab(dir: 1 | -1) {
  if (store.tabs.length < 2) return
  const idx = store.tabs.findIndex((t) => t.id === store.activeId)
  const next = store.tabs[(idx + dir + store.tabs.length) % store.tabs.length]
  activate(next.id)
}

/** 退出前检查全部脏标签 */
export async function confirmQuit(): Promise<boolean> {
  const dirty = store.tabs.filter((t) => !t.hex && !t.readOnly && isDirty(t))
  if (dirty.length === 0) return true
  if (dirty.length === 1) {
    const act = await confirm3(`${dirty[0].name} 有未保存的更改。`)
    if (act === 'save') return await saveTab(dirty[0])
    return act === 'discard'
  }
  return await confirmModal(`${dirty.length} 个标签有未保存的更改,仍要退出吗?未保存内容将丢失。`)
}

// ── 外部修改 / 手动重载 ─────────────────────────────────
export async function reloadTab(t: Tab, silent = false): Promise<void> {
  if (!t.path) return
  try {
    const bytes = await ipc.readFile(t.path)
    const st = await ipc.statFile(t.path)
    if (t.hex) {
      t.hexData = bytes.length > HEX_DISPLAY ? bytes.subarray(0, HEX_DISPLAY) : bytes
      t.hexTruncated = bytes.length > HEX_DISPLAY
      t.mtimeMs = st.mtime_ms
      t.fileSize = st.size
      if (t.id === store.activeId) renderHex(t)
      refreshStatus()
      if (!silent) toast('已从磁盘重新加载')
      return
    }
    if (t.tailLoaded) {
      const tailText = extractTailText(bytes).replace(/\r\n?/g, '\n')
      const histEff = clearCursorHistEffect.of(null)
      if (t.id === store.activeId) {
        const view = store.view!
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: tailText }, effects: histEff })
        t.state = view.state
        t.clean = view.state.doc
      } else {
        t.state = t.state.update({ changes: { from: 0, to: t.state.doc.length, insert: tailText }, effects: histEff }).state
        t.clean = t.state.doc
      }
      t.mtimeMs = st.mtime_ms
      t.fileSize = st.size
      t.dirty = false
      if (!silent) toast('已刷新尾部 2MB 日志')
      renderTabs()
      refreshStatus()
      return
    }
    const { enc, text } = detectEncoding(bytes)
    const docText = text.replace(/\r\n?/g, '\n')
    const histEff = clearCursorHistEffect.of(null)
    if (t.id === store.activeId) {
      const view = store.view!
      const pos = Math.min(view.state.selection.main.head, docText.length)
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: docText }, effects: histEff })
      view.dispatch({ selection: { anchor: pos } })
      t.clean = view.state.doc
    } else {
      t.state = t.state.update({ changes: { from: 0, to: t.state.doc.length, insert: docText }, effects: histEff }).state
      t.clean = t.state.doc
    }
    t.encoding = enc
    t.eol = detectEol(text)
    t.mtimeMs = st.mtime_ms
    t.fileSize = st.size
    t.dirty = false
    if (!silent) toast('已从磁盘重新加载')
    renderTabs()
    refreshStatus()
    updateTitle()
    refreshPreview()
    void attachLang(t)
  } catch (e) {
    if (!silent) toast(`重新加载失败:${e}`)
  }
}

/** 以指定编码重新读取磁盘文件 */
export async function reloadWithEncoding(t: Tab, enc: EncName) {
  if (!t.path || t.hex) return
  if (isDirty(t)) {
    const ok = await confirmModal('当前有未保存的更改,重新打开将丢失。继续吗?')
    if (!ok) return
  }
  try {
    const bytes = await ipc.readFile(t.path)
    const text = decodeAs(bytes, enc)
    const st = await ipc.statFile(t.path)
    const docText = text.replace(/\r\n?/g, '\n')
    const histEff = clearCursorHistEffect.of(null)
    t.encoding = enc
    t.eol = detectEol(text)
    if (t.id === store.activeId) {
      const view = store.view!
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: docText }, effects: histEff })
      t.clean = view.state.doc
    } else {
      t.state = t.state.update({ changes: { from: 0, to: t.state.doc.length, insert: docText }, effects: histEff }).state
      t.clean = t.state.doc
    }
    t.mtimeMs = st.mtime_ms
    t.fileSize = st.size
    t.dirty = false
    renderTabs()
    refreshStatus()
    updateTitle()
    refreshPreview()
    toast(`已以 ${enc} 重新打开`)
  } catch (e) {
    toast(`重新打开失败:${e}`)
  }
}

/** 侧栏重命名后同步已打开的标签(支持文件夹重命名同步其下子标签) */
export function syncRename(oldPath: string, newPath: string) {
  const oldNorm = oldPath.replace(/\//g, '\\').toLowerCase()
  let touchedActive = false
  let touchedAny = false
  for (const t of store.tabs) {
    if (!t.path) continue
    if (samePath(t.path, oldPath)) {
      t.path = newPath
      t.name = basename(newPath)
      touchedAny = true
      if (t.id === store.activeId) touchedActive = true
      if (!t.hex) void attachLang(t)
    } else {
      const tp = t.path.replace(/\//g, '\\').toLowerCase()
      if (tp.startsWith(oldNorm + '\\')) {
        const sep = oldPath.includes('\\') ? '\\' : '/'
        const prefix = oldPath.endsWith('\\') || oldPath.endsWith('/') ? oldPath : oldPath + sep
        t.path = newPath + sep + t.path.slice(prefix.length)
        touchedAny = true
        if (t.id === store.activeId) touchedActive = true
      }
    }
  }
  if (!touchedAny) return
  renderTabs()
  if (touchedActive) {
    const cur = activeTab()
    if (cur) sidebarFollow(cur)
    updateTitle()
    refreshPreview()
  }
  saveSession()
}

// ── 脏标记(防抖精确比对 + 会话草稿) ─────────────────────
let dirtyTimer: ReturnType<typeof setTimeout> | undefined
function scheduleDirtyCheck() {
  clearTimeout(dirtyTimer)
  dirtyTimer = setTimeout(() => {
    const t = activeTab()
    if (!t) return
    const nowDirty = isDirty(t)
    if (nowDirty !== t.dirty) {
      t.dirty = nowDirty
      renderTabs()
      updateTitle()
    }
    saveSession()
  }, 600)
}

/** main.ts 调用:接线编辑器钩子 */
export function initTabs() {
  hooks.onDocChanged = () => {
    const t = activeTab()
    if (!t || t.hex) return
    if (!t.dirty) {
      t.dirty = true
      renderTabs()
      updateTitle()
    }
    refreshStatus()
    refreshPreview()
    notifyLeftDocChange()
    scheduleOutlineRefresh()
    scheduleDirtyCheck()
  }
  syncRecentsMenu()
}
