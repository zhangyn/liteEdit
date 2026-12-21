/**
 * 双标签行级对比面板:算法在 diff-algo.ts,这里只负责选标签与渲染。
 */
import { showPopup } from './popup'
import { activeTab, store } from './state'
import { getDoc } from './tabs'
import { toast } from './toast'
import { diffText } from './diff-algo'

/** 面板渲染行数上限 */
const ROW_CAP = 20_000

// ── 面板 ────────────────────────────────────────────────
let pane: HTMLDivElement | null = null
let body: HTMLDivElement | null = null
let info: HTMLSpanElement | null = null

function ensurePane() {
  if (pane) return
  pane = document.createElement('div')
  pane.id = 'diffpane'
  pane.className = 'hidden'
  pane.innerHTML = `
    <div id="diffpane-head">
      <span id="diffpane-info"></span>
      <button id="diffpane-close" class="icon-btn" title="关闭">×</button>
    </div>
    <div id="diffpane-body"></div>`
  document.body.appendChild(pane)
  body = pane.querySelector('#diffpane-body') as HTMLDivElement
  info = pane.querySelector('#diffpane-info') as HTMLSpanElement
  pane.querySelector('#diffpane-close')!.addEventListener('click', closeDiff)
}

export function closeDiff() {
  if (!pane) return
  pane.classList.add('hidden')
  body!.innerHTML = ''
}

/** 入口:选两个标签做对比(当前标签固定为右侧) */
export function openDiff() {
  const cur = activeTab()
  if (!cur) {
    toast('请先打开要对比的文件')
    return
  }
  if (cur.hex) {
    toast('十六进制视图不支持对比')
    return
  }
  const others = store.tabs.filter((t) => t.id !== cur.id && !t.hex)
  if (others.length === 0) {
    toast('需要至少两个文本标签才能对比')
    return
  }
  if (others.length === 1) {
    renderDiff(others[0].name, getDoc(others[0]).toString(), cur.name, getDoc(cur).toString())
    return
  }
  showPopup(
    Math.round(window.innerWidth / 2 - 140),
    Math.round(window.innerHeight / 3),
    others.map((t) => ({
      label: t.name,
      action: () => renderDiff(t.name, getDoc(t).toString(), cur.name, getDoc(cur).toString()),
    })),
  )
}

function renderDiff(leftName: string, leftText: string, rightName: string, rightText: string) {
  ensurePane()
  const rows = diffText(leftText, rightText)
  const del = rows.reduce((n, r) => n + (r.kind === 'del' ? 1 : 0), 0)
  const ins = rows.reduce((n, r) => n + (r.kind === 'ins' ? 1 : 0), 0)
  info!.textContent =
    del === 0 && ins === 0
      ? `${leftName} 与 ${rightName}:内容相同`
      : `${leftName} → ${rightName}:删除 ${del} 行,新增 ${ins} 行`

  const frag = document.createDocumentFragment()
  const limit = Math.min(rows.length, ROW_CAP)
  for (let i = 0; i < limit; i++) {
    const r = rows[i]
    const row = document.createElement('div')
    row.className = 'dr dr-' + r.kind
    const ln = document.createElement('span')
    ln.className = 'dr-ln'
    ln.textContent = `${r.a ?? ''}`.padStart(5) + ' ' + `${r.b ?? ''}`.padStart(5)
    const sign = document.createElement('span')
    sign.className = 'dr-sign'
    sign.textContent = r.kind === 'del' ? '-' : r.kind === 'ins' ? '+' : ' '
    const text = document.createElement('span')
    text.className = 'dr-text'
    text.textContent = r.text === '' ? ' ' : r.text
    row.append(ln, sign, text)
    frag.appendChild(row)
  }
  if (rows.length > limit) {
    const more = document.createElement('div')
    more.className = 'dr-more'
    more.textContent = `… 已省略 ${rows.length - limit} 行(面板最多显示 ${ROW_CAP} 行)`
    frag.appendChild(more)
  }
  body!.innerHTML = ''
  body!.appendChild(frag)
  pane!.classList.remove('hidden')
}
