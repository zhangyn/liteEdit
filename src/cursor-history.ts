import { StateEffect, StateField } from '@codemirror/state'
import type { EditorView, KeyBinding } from '@codemirror/view'

/** 光标位置历史:单标签内随 EditorState 隔离并映射编辑偏移;另维护跨标签跳转栈 */
interface CursorHist {
  back: number[]
  fwd: number[]
  last: number
}

export interface TabJump {
  tabId: number
  pos: number
}

const MAX = 200
const EMPTY: CursorHist = { back: [], fwd: [], last: -1 }

export const setCursorHistEffect = StateEffect.define<CursorHist>()
export const clearCursorHistEffect = StateEffect.define<null>()

export const cursorHistField = StateField.define<CursorHist>({
  create: () => EMPTY,
  update(value, tr) {
    const set = tr.effects.find((e) => e.is(setCursorHistEffect))
    if (set) return set.value
    if (tr.effects.some((e) => e.is(clearCursorHistEffect))) {
      return { back: [], fwd: [], last: tr.state.selection.main.head }
    }

    let back = value.back
    let fwd = value.fwd
    let last = value.last

    if (tr.docChanged && last >= 0) {
      const docLen = tr.state.doc.length
      const map = (p: number) => Math.max(0, Math.min(tr.changes.mapPos(p, -1), docLen))
      back = back.map(map)
      fwd = fwd.map(map)
      last = map(last)
    }

    if (!tr.selection) {
      return back === value.back && fwd === value.fwd && last === value.last ? value : { back, fwd, last }
    }

    const pos = tr.state.selection.main.head
    if (last < 0) return { back, fwd, last: pos }
    if (pos === last) return { back, fwd, last }

    const doc = tr.state.doc
    const lineA = doc.lineAt(Math.min(last, doc.length)).number
    const lineB = doc.lineAt(pos).number
    // 跨行或同行大幅跳转才入栈(日常输入/微调不污染历史)
    if (lineA !== lineB || Math.abs(pos - last) > 60) {
      const nextBack = back.length >= MAX ? [...back.slice(back.length - MAX + 1), last] : [...back, last]
      return { back: nextBack, fwd: [], last: pos }
    }
    return { back, fwd, last: pos }
  },
})

// ── 跨标签导航历史(支持 Alt+←/→ 及标签内历史耗尽时自动衔接) ──
const tabBack: TabJump[] = []
const tabFwd: TabJump[] = []
let navigatingTab = false
let tabHook: ((tabId: number, pos: number) => void) | null = null

export function setTabJumpHook(fn: (tabId: number, pos: number) => void) {
  tabHook = fn
}

export function isNavigatingTab(): boolean {
  return navigatingTab
}

/** 切换标签或点击搜索结果跳转时记录来源位置 */
export function recordTabJump(tabId: number, pos: number) {
  if (navigatingTab) return
  const top = tabBack[tabBack.length - 1]
  if (top && top.tabId === tabId && top.pos === pos) return
  tabBack.push({ tabId, pos })
  if (tabBack.length > MAX) tabBack.shift()
  tabFwd.length = 0
}

/** 清理已关闭标签的跨标签历史 */
export function pruneTabHistory(aliveIds: Set<number>) {
  for (let i = tabBack.length - 1; i >= 0; i--) {
    if (!aliveIds.has(tabBack[i].tabId)) tabBack.splice(i, 1)
  }
  for (let i = tabFwd.length - 1; i >= 0; i--) {
    if (!aliveIds.has(tabFwd[i].tabId)) tabFwd.splice(i, 1)
  }
}

function doTabJump(view: EditorView, dir: 'back' | 'fwd', currentTabId: number): boolean {
  if (!tabHook) return false
  const src = dir === 'back' ? tabBack : tabFwd
  const dst = dir === 'back' ? tabFwd : tabBack
  const curPos = view.state.selection.main.head
  while (src.length) {
    const entry = src.pop()!
    if (entry.tabId === currentTabId && entry.pos === curPos) continue
    dst.push({ tabId: currentTabId, pos: curPos })
    if (dst.length > MAX) dst.shift()
    navigatingTab = true
    try {
      tabHook(entry.tabId, entry.pos)
    } finally {
      navigatingTab = false
    }
    return true
  }
  return false
}

export function navBack(view: EditorView): boolean {
  const hist = view.state.field(cursorHistField, false)
  if (hist && hist.back.length) return goBack(view)
  const curId = tabHook?.(-1, -1) ?? -1
  return doTabJump(view, 'back', curId)
}

export function navForward(view: EditorView): boolean {
  const hist = view.state.field(cursorHistField, false)
  if (hist && hist.fwd.length) return goForward(view)
  const curId = tabHook?.(-1, -1) ?? -1
  return doTabJump(view, 'fwd', curId)
}

export function goBack(view: EditorView): boolean {
  const hist = view.state.field(cursorHistField, false)
  if (!hist || !hist.back.length) {
    const curId = tabHook?.(-1, -1) ?? -1
    return doTabJump(view, 'back', curId)
  }
  const cur = view.state.selection.main.head
  const nextBack = [...hist.back]
  let target = -1
  while (nextBack.length) {
    const p = nextBack.pop()!
    if (p !== cur && p >= 0 && p <= view.state.doc.length) {
      target = p
      break
    }
  }
  if (target < 0) {
    view.dispatch({ effects: setCursorHistEffect.of({ back: nextBack, fwd: hist.fwd, last: cur }) })
    return false
  }
  const nextFwd = hist.fwd.length >= MAX ? [...hist.fwd.slice(hist.fwd.length - MAX + 1), cur] : [...hist.fwd, cur]
  view.dispatch({
    selection: { anchor: target },
    scrollIntoView: true,
    effects: setCursorHistEffect.of({ back: nextBack, fwd: nextFwd, last: target }),
  })
  return true
}

export function goForward(view: EditorView): boolean {
  const hist = view.state.field(cursorHistField, false)
  if (!hist || !hist.fwd.length) {
    const curId = tabHook?.(-1, -1) ?? -1
    return doTabJump(view, 'fwd', curId)
  }
  const cur = view.state.selection.main.head
  const nextFwd = [...hist.fwd]
  let target = -1
  while (nextFwd.length) {
    const p = nextFwd.pop()!
    if (p !== cur && p >= 0 && p <= view.state.doc.length) {
      target = p
      break
    }
  }
  if (target < 0) {
    view.dispatch({ effects: setCursorHistEffect.of({ back: hist.back, fwd: nextFwd, last: cur }) })
    return false
  }
  const nextBack = hist.back.length >= MAX ? [...hist.back.slice(hist.back.length - MAX + 1), cur] : [...hist.back, cur]
  view.dispatch({
    selection: { anchor: target },
    scrollIntoView: true,
    effects: setCursorHistEffect.of({ back: nextBack, fwd: nextFwd, last: target }),
  })
  return true
}

export const cursorHistoryKeymap: KeyBinding[] = [
  { key: 'Mod-Shift-ArrowLeft', run: goBack },
  { key: 'Mod-Shift-ArrowRight', run: goForward },
  { key: 'Alt-ArrowLeft', run: navBack },
  { key: 'Alt-ArrowRight', run: navForward },
]
