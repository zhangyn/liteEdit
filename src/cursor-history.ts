import { StateEffect, StateField } from '@codemirror/state'
import type { EditorView, KeyBinding } from '@codemirror/view'

/** 光标位置历史(按标签随 EditorState 隔离,文档编辑时通过 mapPos 自动修正偏移) */
interface CursorHist {
  back: number[]
  fwd: number[]
  last: number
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

export function goBack(view: EditorView): boolean {
  const hist = view.state.field(cursorHistField, false)
  if (!hist || !hist.back.length) return false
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
  if (!hist || !hist.fwd.length) return false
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
]
