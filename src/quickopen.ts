import { ipc } from './ipc'
import { activeTab, settings } from './state'
import { dirname, openPath } from './tabs'
import { getSidebarRoot, revealInSidebar } from './sidebar'
import { toast } from './toast'

const SKIP = new Set(['node_modules', '.git', 'target', 'dist', '__pycache__', '.svn', '.idea', '.vscode', '$RECYCLE.BIN'])
const MAX_FILES = 5000
const MAX_DEPTH = 10

let cachedRoot: string | null = null
let cachedFiles: string[] = []
let cacheTime = 0

async function walkFiles(dir: string, depth: number, out: string[]) {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return
  let entries
  try {
    entries = await ipc.readDir(dir)
  } catch {
    return
  }
  for (const e of entries) {
    if (out.length >= MAX_FILES) return
    if (e.is_dir) {
      if (!SKIP.has(e.name) && !e.name.startsWith('.')) await walkFiles(e.path, depth + 1, out)
    } else {
      out.push(e.path)
    }
  }
}

/** 轻量子序列模糊匹配打分(越高越靠前) */
export function fuzzyScore(query: string, relPath: string): number {
  const q = query.toLowerCase()
  const t = relPath.toLowerCase()
  const name = relPath.split(/[\\/]/).pop() ?? relPath
  const nl = name.toLowerCase()
  if (nl === q) return 1000
  if (nl.startsWith(q)) return 800 - nl.length
  if (nl.includes(q)) return 600 - (nl.indexOf(q) * 2 + nl.length * 0.1)
  if (t.includes(q)) return 400 - t.length * 0.1

  // 子序列匹配(允许缩写如 "tjv" 命中 "T1.java")
  let qi = 0
  let score = 100
  let streak = 0
  for (let i = 0; i < nl.length && qi < q.length; i++) {
    if (nl[i] === q[qi]) {
      qi++
      streak++
      if (i === 0 || '/\\._-'.includes(nl[i - 1])) score += 15
      score += streak * 4
    } else {
      streak = 0
    }
  }
  return qi === q.length ? score - relPath.length * 0.05 : -1
}

/** 打开 Ctrl+P 快速模糊查找文件浮层 */
export async function openQuickOpen() {
  const t = activeTab()
  const root = getSidebarRoot() ?? (t?.path ? dirname(t.path) : null) ?? cachedRoot
  if (!root) {
    toast('请先打开一个文件或在侧栏选择目录')
    return
  }
  if (cachedRoot !== root || Date.now() - cacheTime > 15_000) {
    cachedRoot = root
    const list: string[] = []
    await walkFiles(root, 0, list)
    cachedFiles = list
    cacheTime = Date.now()
  }

  const layer = document.getElementById('modal-layer')!
  layer.innerHTML = ''
  const mask = document.createElement('div')
  mask.className = 'modal-mask'
  const box = document.createElement('div')
  box.className = 'modal-box'
  box.style.cssText = 'min-width:460px;max-width:560px;padding:12px 14px'
  box.innerHTML = `
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
      <input id="qo-input" placeholder="输入文件名模糊搜索(回车打开，Esc 取消)" style="flex:1;padding:6px 8px;font:inherit;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);outline:none">
      <span id="qo-count" style="font-size:11px;color:var(--fg-dim);white-space:nowrap"></span>
    </div>
    <div id="qo-list" style="max-height:320px;overflow:auto;border:1px solid var(--border);border-radius:4px;background:var(--bg)"></div>`
  mask.appendChild(box)
  layer.appendChild(mask)
  layer.classList.add('visible')

  const input = box.querySelector('#qo-input') as HTMLInputElement
  const countEl = box.querySelector('#qo-count') as HTMLSpanElement
  const listEl = box.querySelector('#qo-list') as HTMLDivElement
  let matches: { path: string; rel: string; score: number }[] = []
  let activeIdx = 0

  const rootNorm = root.replace(/[\\/]+$/, '')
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
  box.addEventListener('keydown', (e) => e.stopPropagation())

  const openItem = async (idx: number) => {
    const item = matches[idx]
    if (!item) return
    close()
    const tab = await openPath(item.path)
    if (tab?.path && settings.sidebar) {
      void revealInSidebar(tab.path)
    }
  }

  const render = () => {
    const q = input.value.trim()
    const scored: typeof matches = []
    for (const p of cachedFiles) {
      const rel = p.toLowerCase().startsWith(rootNorm.toLowerCase()) ? p.slice(rootNorm.length + 1) : p
      const sc = q ? fuzzyScore(q, rel) : 100 - rel.length * 0.01
      if (sc >= 0) scored.push({ path: p, rel, score: sc })
    }
    scored.sort((a, b) => b.score - a.score)
    matches = scored.slice(0, 60)
    activeIdx = 0
    countEl.textContent = `${matches.length}/${cachedFiles.length}`
    listEl.innerHTML = ''
    matches.forEach((m, i) => {
      const div = document.createElement('div')
      div.className = 'qo-item' + (i === activeIdx ? ' active' : '')
      div.textContent = m.rel
      div.title = m.path
      div.addEventListener('click', () => void openItem(i))
      listEl.appendChild(div)
    })
  }

  const updateActive = () => {
    const items = listEl.querySelectorAll('.qo-item')
    items.forEach((el, i) => el.classList.toggle('active', i === activeIdx))
    ;(items[activeIdx] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' })
  }

  input.addEventListener('input', render)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (matches.length) { activeIdx = (activeIdx + 1) % matches.length; updateActive() }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (matches.length) { activeIdx = (activeIdx - 1 + matches.length) % matches.length; updateActive() }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      void openItem(activeIdx)
    }
  })
  mask.addEventListener('mousedown', (e) => { if (e.target === mask) close() })
  input.focus()
  render()
}
