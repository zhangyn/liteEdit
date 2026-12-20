import { activeTab, store } from './state'
import { detectEncoding } from './encoding'
import { ipc } from './ipc'
import { toast } from './toast'

export type DiffKind = 'eq' | 'add' | 'del' | 'chg'

export interface DiffRow {
  kind: DiffKind
  leftNo?: number
  left?: string
  rightNo?: number
  right?: string
}

interface RawOp {
  type: 'eq' | 'del' | 'add'
  aIdx?: number
  bIdx?: number
}

const MAX_DIFF_LINES = 20_000

/** 纯 TS 行级差异计算:先裁公共前后缀,再用 Myers O(ND) 算法(超大差异安全回退) */
export function computeDiff(leftText: string, rightText: string): { rows: DiffRow[]; added: number; deleted: number; changed: number } {
  const a = leftText === '' ? [] : leftText.replace(/\r\n?/g, '\n').split('\n')
  const b = rightText === '' ? [] : rightText.replace(/\r\n?/g, '\n').split('\n')

  let prefix = 0
  const minLen = Math.min(a.length, b.length)
  while (prefix < minLen && a[prefix] === b[prefix]) prefix++

  let suffix = 0
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++
  }

  const midA = a.slice(prefix, a.length - suffix)
  const midB = b.slice(prefix, b.length - suffix)
  const ops: RawOp[] = []
  for (let i = 0; i < prefix; i++) ops.push({ type: 'eq', aIdx: i, bIdx: i })
  ops.push(...diffMiddle(midA, midB, prefix, prefix))
  for (let i = 0; i < suffix; i++) {
    ops.push({ type: 'eq', aIdx: a.length - suffix + i, bIdx: b.length - suffix + i })
  }

  // 将相邻 del+add 块配对为 chg 并排行
  const rows: DiffRow[] = []
  let added = 0
  let deleted = 0
  let changed = 0
  let i = 0
  while (i < ops.length) {
    const op = ops[i]
    if (op.type === 'eq') {
      rows.push({ kind: 'eq', leftNo: op.aIdx! + 1, left: a[op.aIdx!], rightNo: op.bIdx! + 1, right: b[op.bIdx!] })
      i++
      continue
    }
    const dels: number[] = []
    const adds: number[] = []
    while (i < ops.length && ops[i].type !== 'eq') {
      if (ops[i].type === 'del') dels.push(ops[i].aIdx!)
      else adds.push(ops[i].bIdx!)
      i++
    }
    const pair = Math.min(dels.length, adds.length)
    changed += pair
    deleted += dels.length - pair
    added += adds.length - pair
    for (let k = 0; k < pair; k++) {
      rows.push({
        kind: 'chg',
        leftNo: dels[k] + 1,
        left: a[dels[k]],
        rightNo: adds[k] + 1,
        right: b[adds[k]],
      })
    }
    for (let k = pair; k < dels.length; k++) {
      rows.push({ kind: 'del', leftNo: dels[k] + 1, left: a[dels[k]] })
    }
    for (let k = pair; k < adds.length; k++) {
      rows.push({ kind: 'add', rightNo: adds[k] + 1, right: b[adds[k]] })
    }
  }
  return { rows, added, deleted, changed }
}

function diffMiddle(a: string[], b: string[], aOff: number, bOff: number): RawOp[] {
  if (a.length === 0) return b.map((_, j) => ({ type: 'add', bIdx: bOff + j }))
  if (b.length === 0) return a.map((_, i) => ({ type: 'del', aIdx: aOff + i }))
  const maxD = Math.min(a.length + b.length, 2000)
  if (a.length + b.length > MAX_DIFF_LINES) {
    return [...a.map((_, i) => ({ type: 'del' as const, aIdx: aOff + i })), ...b.map((_, j) => ({ type: 'add' as const, bIdx: bOff + j }))]
  }
  const v = new Int32Array(2 * maxD + 1)
  const offset = maxD
  const trace: Int32Array[] = []
  let foundD = -1
  for (let d = 0; d <= maxD; d++) {
    trace.push(v.slice())
    for (let k = -d; k <= d; k += 2) {
      let x: number
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1]
      } else {
        x = v[offset + k - 1] + 1
      }
      let y = x - k
      while (x < a.length && y < b.length && a[x] === b[y]) {
        x++
        y++
      }
      v[offset + k] = x
      if (x >= a.length && y >= b.length) {
        foundD = d
        break
      }
    }
    if (foundD >= 0) break
  }
  if (foundD < 0) {
    return [...a.map((_, i) => ({ type: 'del' as const, aIdx: aOff + i })), ...b.map((_, j) => ({ type: 'add' as const, bIdx: bOff + j }))]
  }
  // 回溯路径
  const rev: RawOp[] = []
  let x = a.length
  let y = b.length
  for (let d = foundD; d > 0; d--) {
    const prev = trace[d]
    const k = x - y
    const prevK = k === -d || (k !== d && prev[offset + k - 1] < prev[offset + k + 1]) ? k + 1 : k - 1
    const prevX = prev[offset + prevK]
    const prevY = prevX - prevK
    while (x > prevX && y > prevY) {
      x--
      y--
      rev.push({ type: 'eq', aIdx: aOff + x, bIdx: bOff + y })
    }
    if (x === prevX) {
      y--
      rev.push({ type: 'add', bIdx: bOff + y })
    } else {
      x--
      rev.push({ type: 'del', aIdx: aOff + x })
    }
  }
  while (x > 0 && y > 0) {
    x--
    y--
    rev.push({ type: 'eq', aIdx: aOff + x, bIdx: bOff + y })
  }
  rev.reverse()
  return rev
}

// ── 双栏对比覆盖层 UI ─────────────────────────────────────
type SourceVal = string // "tab:<id>" | "disk" | "clipboard"

let diffRows: DiffRow[] = []
let diffIndices: number[] = []
let curDiffIdx = -1

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** 对修改行做轻量前后缀裁切,高亮精确变更片段 */
function renderInlinePair(a: string, b: string): [string, string] {
  let p = 0
  const minLen = Math.min(a.length, b.length)
  while (p < minLen && a[p] === b[p]) p++
  let s = 0
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  const aMid = a.slice(p, a.length - s)
  const bMid = b.slice(p, b.length - s)
  const leftHtml =
    escHtml(a.slice(0, p)) + (aMid ? `<span class="d-mark">${escHtml(aMid)}</span>` : '') + escHtml(a.slice(a.length - s))
  const rightHtml =
    escHtml(b.slice(0, p)) + (bMid ? `<span class="d-mark">${escHtml(bMid)}</span>` : '') + escHtml(b.slice(b.length - s))
  return [leftHtml, rightHtml]
}

function buildDiffOverlay(): HTMLElement {
  let overlay = document.getElementById('diff-overlay')
  if (overlay) return overlay
  overlay = document.createElement('div')
  overlay.id = 'diff-overlay'
  overlay.className = 'hidden'
  overlay.innerHTML = `
    <div class="diff-head">
      <span class="diff-title">双栏文本对比</span>
      <select id="diff-left" class="diff-sel"></select>
      <button id="diff-swap" class="diff-btn" title="互换左右">⇄</button>
      <select id="diff-right" class="diff-sel"></select>
      <button id="diff-run" class="diff-btn primary">对比</button>
      <button id="diff-prev" class="diff-btn" title="上一处差异">↑ 上一处</button>
      <button id="diff-next" class="diff-btn" title="下一处差异">↓ 下一处</button>
      <span id="diff-stats" class="diff-stats"></span>
      <span style="flex:1"></span>
      <button id="diff-close" class="icon-btn" title="关闭 (Esc)">×</button>
    </div>
    <div id="diff-body" class="diff-body"></div>`
  document.body.appendChild(overlay)

  overlay.querySelector('#diff-close')!.addEventListener('click', closeDiff)
  overlay.querySelector('#diff-run')!.addEventListener('click', () => void runDiff())
  overlay.querySelector('#diff-swap')!.addEventListener('click', () => {
    const l = overlay.querySelector('#diff-left') as HTMLSelectElement
    const r = overlay.querySelector('#diff-right') as HTMLSelectElement
    const tmp = l.value
    l.value = r.value
    r.value = tmp
    void runDiff()
  })
  overlay.querySelector('#diff-prev')!.addEventListener('click', () => jumpDiff(-1))
  overlay.querySelector('#diff-next')!.addEventListener('click', () => jumpDiff(1))
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closeDiff()
    }
  })
  return overlay
}

export function closeDiff() {
  const overlay = document.getElementById('diff-overlay')
  if (overlay) overlay.classList.add('hidden')
}

function populateSources(leftSel: HTMLSelectElement, rightSel: HTMLSelectElement, preferRight?: SourceVal) {
  const prevL = leftSel.value
  const prevR = rightSel.value
  const tabs = store.tabs.filter((t) => !t.hex)
  const opts: { v: SourceVal; label: string }[] = [
    ...tabs.map((t) => ({ v: `tab:${t.id}`, label: `标签: ${t.name}` })),
    { v: 'clipboard', label: '剪贴板内容' },
    { v: 'disk', label: '当前文件(磁盘版本)' },
  ]
  const html = opts.map((o) => `<option value="${o.v}">${escHtml(o.label)}</option>`).join('')
  leftSel.innerHTML = html
  rightSel.innerHTML = html

  const cur = activeTab()
  const defL = cur && !cur.hex ? `tab:${cur.id}` : tabs[0] ? `tab:${tabs[0].id}` : 'clipboard'
  const other = tabs.find((t) => `tab:${t.id}` !== defL)
  const defR = preferRight ?? (other ? `tab:${other.id}` : cur?.path ? 'disk' : 'clipboard')

  leftSel.value = opts.some((o) => o.v === prevL) ? prevL : defL
  rightSel.value = opts.some((o) => o.v === prevR) ? prevR : defR
}

async function resolveSource(val: SourceVal): Promise<string> {
  if (val === 'clipboard') return await navigator.clipboard.readText()
  if (val === 'disk') {
    const t = activeTab()
    if (!t?.path) throw new Error('当前标签无对应磁盘文件')
    const bytes = await ipc.readFile(t.path)
    return detectEncoding(bytes).text
  }
  if (val.startsWith('tab:')) {
    const id = Number(val.slice(4))
    const t = store.tabs.find((x) => x.id === id)
    if (!t) throw new Error('标签已关闭')
    const doc = t.id === store.activeId ? store.view!.state.doc : t.state.doc
    return doc.toString()
  }
  return ''
}

async function runDiff() {
  const leftSel = document.getElementById('diff-left') as HTMLSelectElement
  const rightSel = document.getElementById('diff-right') as HTMLSelectElement
  const statsEl = document.getElementById('diff-stats')!
  const bodyEl = document.getElementById('diff-body')!
  try {
    const [leftText, rightText] = await Promise.all([resolveSource(leftSel.value), resolveSource(rightSel.value)])
    const res = computeDiff(leftText, rightText)
    diffRows = res.rows
    diffIndices = []
    for (let i = 0; i < diffRows.length; i++) {
      if (diffRows[i].kind !== 'eq') diffIndices.push(i)
    }
    curDiffIdx = diffIndices.length ? 0 : -1
    const totalDiff = diffIndices.length
    statsEl.innerHTML = totalDiff === 0
      ? '<span class="ds-eq">完全一致</span>'
      : `<span class="ds-add">+${res.added}</span> <span class="ds-del">-${res.deleted}</span> <span class="ds-chg">~${res.changed}</span>`

    const cap = Math.min(diffRows.length, 8000)
    const html: string[] = []
    html.push('<div class="diff-grid">')
    for (let i = 0; i < cap; i++) {
      const r = diffRows[i]
      const cls = r.kind === 'eq' ? '' : ` d-${r.kind}`
      let leftCell = ''
      let rightCell = ''
      if (r.kind === 'chg' && r.left !== undefined && r.right !== undefined) {
        const [lh, rh] = renderInlinePair(r.left, r.right)
        leftCell = lh
        rightCell = rh
      } else {
        leftCell = r.left !== undefined ? escHtml(r.left) : ''
        rightCell = r.right !== undefined ? escHtml(r.right) : ''
      }
      html.push(
        `<div class="diff-row${cls}" data-row="${i}">` +
          `<div class="d-no">${r.leftNo ?? ''}</div>` +
          `<div class="d-code">${leftCell}</div>` +
          `<div class="d-no">${r.rightNo ?? ''}</div>` +
          `<div class="d-code">${rightCell}</div>` +
          `</div>`,
      )
    }
    if (diffRows.length > cap) {
      html.push(`<div class="diff-trunc">… 差异过多，仅显示前 ${cap} 行</div>`)
    }
    html.push('</div>')
    bodyEl.innerHTML = html.join('')
    if (curDiffIdx >= 0) highlightCur(false)
  } catch (e) {
    toast(`对比失败:${e instanceof Error ? e.message : e}`)
  }
}

function highlightCur(smooth = true) {
  const bodyEl = document.getElementById('diff-body')
  if (!bodyEl) return
  bodyEl.querySelectorAll('.diff-row.d-cur').forEach((el) => el.classList.remove('d-cur'))
  if (curDiffIdx < 0 || curDiffIdx >= diffIndices.length) return
  const rowIdx = diffIndices[curDiffIdx]
  const el = bodyEl.querySelector(`.diff-row[data-row="${rowIdx}"]`) as HTMLElement | null
  if (el) {
    el.classList.add('d-cur')
    el.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' })
  }
}

function jumpDiff(dir: 1 | -1) {
  if (!diffIndices.length) return
  curDiffIdx = (curDiffIdx + dir + diffIndices.length) % diffIndices.length
  highlightCur(true)
}

/** 打开双栏文本对比面板 */
export function openDiffDialog(preferRight?: SourceVal) {
  const tabs = store.tabs.filter((t) => !t.hex)
  if (tabs.length === 0) {
    toast('请先打开至少一个文本标签再进行对比')
    return
  }
  const overlay = buildDiffOverlay()
  const leftSel = overlay.querySelector('#diff-left') as HTMLSelectElement
  const rightSel = overlay.querySelector('#diff-right') as HTMLSelectElement
  populateSources(leftSel, rightSel, preferRight)
  overlay.classList.remove('hidden')
  void runDiff()
}
