import { EditorView } from '@codemirror/view'
import { createView, applyTabCompartments } from './editor'
import { activeTab, isTabReadOnly, saveSettings, settings, store, type Tab } from './state'
import { isDirty, renderTabs } from './tabs'
import { refreshStatus } from './statusbar'
import { toast } from './toast'

let rightView: EditorView | null = null
let rightTabId: number | null = null
let mirrorMode = false
let syncing = false

const el = (id: string) => document.getElementById(id)!

export function isSplitOpen(): boolean {
  return !!rightView && !el('split-pane').classList.contains('hidden')
}

/** 返回右侧分屏视图(若正在显示目标标签) */
export function getRightDoc(tabId: number) {
  if (rightView && rightTabId === tabId) return rightView.state.doc
  return null
}

/** 左侧主视图文档变更时,若处于同文件对照分屏,同步到右侧 */
export function notifyLeftDocChange() {
  if (!rightView || !mirrorMode || syncing) return
  if (isTabReadOnly(activeTab())) return
  const left = store.view
  if (!left) return
  const leftText = left.state.doc.toString()
  const rightText = rightView.state.doc.toString()
  if (leftText === rightText) return
  syncing = true
  try {
    rightView.dispatch({ changes: { from: 0, to: rightView.state.doc.length, insert: leftText } })
  } finally {
    syncing = false
  }
}

/** 标签只读锁定切换时同步右侧分屏视图 */
export function syncSplitLock(t: Tab) {
  if (rightView && rightTabId === t.id) {
    applyTabCompartments(rightView, t)
  }
}

function populateSelect() {
  const sel = el('split-sel') as HTMLSelectElement
  const tabs = store.tabs.filter((t) => !t.hex)
  const cur = activeTab()
  const opts: { v: string; label: string }[] = [
    ...tabs.map((t) => ({ v: `tab:${t.id}`, label: t.name })),
    { v: 'mirror', label: `${cur?.name ?? '当前文件'} (同文件对照)` },
  ]
  sel.innerHTML = opts.map((o) => `<option value="${o.v}">${o.label}</option>`).join('')
  sel.value = mirrorMode ? 'mirror' : rightTabId ? `tab:${rightTabId}` : 'mirror'
}

function mountRight(target: number | 'mirror') {
  const host = el('editor-host-right')
  const cur = activeTab()
  if (!cur || cur.hex || !store.view) return

  if (rightView) {
    rightView.destroy()
    rightView = null
  }

  if (target === 'mirror') {
    mirrorMode = true
    rightTabId = cur.id
    const doc = store.view.state.doc.toString()
    rightView = createView(host, doc, [
      EditorView.updateListener.of((u) => {
        if (syncing) return
        if (u.docChanged && store.view && !isTabReadOnly(activeTab())) {
          syncing = true
          try {
            store.view.dispatch({
              changes: { from: 0, to: store.view.state.doc.length, insert: u.state.doc.toString() },
            })
          } finally {
            syncing = false
          }
        }
      }),
    ])
    applyTabCompartments(rightView, cur)
  } else {
    const t = store.tabs.find((x) => x.id === target && !x.hex)
    if (!t) return
    mirrorMode = false
    rightTabId = t.id
    const doc = (t.id === store.activeId ? store.view.state.doc : t.state.doc).toString()
    rightView = createView(host, doc, [
      EditorView.updateListener.of((u) => {
        if (syncing || !rightView) return
        const targetTab = store.tabs.find((x) => x.id === rightTabId)
        if (!targetTab) return
        targetTab.state = rightView.state
        if (u.docChanged) {
          if (!targetTab.dirty) {
            targetTab.dirty = true
            renderTabs()
          }
          refreshStatus()
        }
        if (u.selectionSet && rightView.hasFocus) {
          const head = rightView.state.selection.main.head
          const line = rightView.state.doc.lineAt(head)
          el('st-pos').textContent = `行 ${line.number}, 列 ${head - line.from + 1}`
        }
      }),
    ])
    applyTabCompartments(rightView, t)
  }
  populateSelect()
}

export function syncSplitOnActivate() {
  if (!isSplitOpen()) return
  const cur = activeTab()
  if (!cur || cur.hex) {
    closeSplit(false)
    return
  }
  if (mirrorMode) {
    mountRight('mirror')
  } else if (rightTabId === cur.id) {
    // 左侧切到了右侧正显示的标签 → 右侧自动切到另一标签或转为同文件对照
    const other = store.tabs.find((x) => !x.hex && x.id !== cur.id)
    mountRight(other ? other.id : 'mirror')
  } else {
    if (rightTabId && !store.tabs.some((x) => x.id === rightTabId)) {
      const other = store.tabs.find((x) => !x.hex && x.id !== cur.id)
      mountRight(other ? other.id : 'mirror')
    } else {
      populateSelect()
    }
  }
}

export function syncSplitOnClose(closedId: number) {
  if (!isSplitOpen()) return
  const cur = activeTab()
  if (!cur || cur.hex) {
    closeSplit(false)
    return
  }
  if (rightTabId === closedId || (rightTabId && !store.tabs.some((x) => x.id === rightTabId))) {
    const other = store.tabs.find((x) => !x.hex && x.id !== cur.id)
    mountRight(other ? other.id : 'mirror')
  } else {
    populateSelect()
  }
}

export function openSplit() {
  const cur = activeTab()
  if (!cur || cur.hex) {
    toast('请先打开一个文本标签再分屏')
    return
  }
  el('split-divider').classList.remove('hidden')
  el('split-pane').classList.remove('hidden')
  settings.splitEditor = true
  saveSettings()
  const other = store.tabs.find((x) => !x.hex && x.id !== cur.id)
  mountRight(other ? other.id : 'mirror')
}

export function closeSplit(persist = true) {
  if (rightView) {
    if (!mirrorMode && rightTabId) {
      const t = store.tabs.find((x) => x.id === rightTabId)
      if (t) {
        t.state = rightView.state
        t.dirty = isDirty(t)
      }
    }
    rightView.destroy()
    rightView = null
  }
  rightTabId = null
  mirrorMode = false
  el('split-divider').classList.add('hidden')
  el('split-pane').classList.add('hidden')
  if (persist) {
    settings.splitEditor = false
    saveSettings()
  }
}

export function toggleSplit() {
  if (isSplitOpen()) closeSplit(true)
  else openSplit()
}

export function initSplit() {
  el('split-sel').addEventListener('change', () => {
    const val = (el('split-sel') as HTMLSelectElement).value
    if (val === 'mirror') mountRight('mirror')
    else if (val.startsWith('tab:')) mountRight(Number(val.slice(4)))
  })
  el('split-close').addEventListener('click', () => closeSplit(true))
}
