/**
 * 命令面板(Ctrl+Shift+P):模糊搜索所有菜单动作。
 * 只是 dispatchAction 的另一张脸 —— 动作实现仍在 main.ts,这里不重复一份。
 */
import { COMMANDS, type CommandSpec } from './commands'

const MAX_SHOWN = 200

let dispatchFn: (id: string) => void = () => {}
let overlay: HTMLDivElement | null = null
let input: HTMLInputElement | null = null
let listBox: HTMLDivElement | null = null
let shown: CommandSpec[] = []
let sel = 0

/**
 * 子序列模糊匹配:按顺序命中即可。
 * 连续命中、词首(空格/分隔符后)命中加分,命中越靠前得分越高;不命中返回 -1。
 */
function fuzzyScore(query: string, text: string): number {
  if (!query) return 1
  const q = query.toLowerCase()
  const t = text.toLowerCase()
  let ti = 0
  let score = 0
  let streak = 0
  for (const ch of q) {
    const at = t.indexOf(ch, ti)
    if (at < 0) return -1
    score += 10 + streak * 6
    if (at === 0 || /[\s\-_/·()]/.test(t[at - 1])) score += 8
    score -= Math.min(at, 20) // 越靠前越好
    streak = at === ti ? streak + 1 : 0
    ti = at + 1
  }
  return score
}

function ensureUi() {
  if (overlay) return
  overlay = document.createElement('div')
  overlay.id = 'palette'
  overlay.className = 'hidden'
  overlay.innerHTML = `
    <div id="palette-mask"></div>
    <div id="palette-box">
      <input id="palette-input" spellcheck="false" autocomplete="off"
             placeholder="输入命令…(↑↓ 选择,Enter 执行,Esc 关闭)" />
      <div id="palette-list"></div>
    </div>`
  document.body.appendChild(overlay)
  input = overlay.querySelector('#palette-input') as HTMLInputElement
  listBox = overlay.querySelector('#palette-list') as HTMLDivElement
  overlay.querySelector('#palette-mask')!.addEventListener('mousedown', () => closePalette())
  input.addEventListener('input', () => render(input!.value))
  input.addEventListener('keydown', onKey)
}

function onKey(e: KeyboardEvent) {
  // 面板里按键一律不外传:否则会同时触发 main 的兜底键表或编辑器键位
  e.stopPropagation()
  if (e.key === 'Escape') {
    e.preventDefault()
    closePalette()
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    move(1)
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    move(-1)
  } else if (e.key === 'Home' || e.key === 'PageUp') {
    e.preventDefault()
    sel = 0
    paint()
  } else if (e.key === 'End' || e.key === 'PageDown') {
    e.preventDefault()
    sel = Math.max(0, shown.length - 1)
    paint()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    runAt(sel)
  }
}

function move(d: number) {
  if (!shown.length) return
  sel = (sel + d + shown.length) % shown.length
  paint()
}

function render(query: string) {
  const q = query.trim()
  if (!q) {
    shown = COMMANDS.slice(0, MAX_SHOWN)
  } else {
    const hits: { spec: CommandSpec; score: number }[] = []
    for (const spec of COMMANDS) {
      const byLabel = fuzzyScore(q, spec.label)
      const byId = fuzzyScore(q, spec.id)
      if (byLabel < 0 && byId < 0) continue
      // 中文标签命中优先于命令 id 命中
      hits.push({ spec, score: Math.max(byLabel, byId + (byLabel >= 0 ? -1 : 0)) })
    }
    hits.sort((a, b) => b.score - a.score)
    shown = hits.slice(0, MAX_SHOWN).map((h) => h.spec)
  }
  sel = 0
  paint()
}

function paint() {
  if (!listBox) return
  listBox.innerHTML = ''
  if (!shown.length) {
    const empty = document.createElement('div')
    empty.className = 'pl-empty'
    empty.textContent = '没有匹配的命令'
    listBox.appendChild(empty)
    return
  }
  shown.forEach((spec, i) => {
    const row = document.createElement('div')
    row.className = 'pl-row' + (i === sel ? ' sel' : '')
    const group = document.createElement('span')
    group.className = 'pl-group'
    group.textContent = spec.group
    const label = document.createElement('span')
    label.className = 'pl-label'
    label.textContent = spec.label
    const keys = document.createElement('span')
    keys.className = 'pl-keys'
    keys.textContent = spec.keys ?? ''
    row.append(group, label, keys)
    row.addEventListener('mousedown', (e) => {
      e.preventDefault()
      runAt(i)
    })
    listBox!.appendChild(row)
  })
  listBox.querySelector('.pl-row.sel')?.scrollIntoView({ block: 'nearest' })
}

function runAt(i: number) {
  const spec = shown[i]
  if (!spec) return
  closePalette()
  dispatchFn(spec.id)
}

export function initPalette(dispatch: (id: string) => void) {
  dispatchFn = dispatch
}

export function openPalette() {
  ensureUi()
  overlay!.classList.remove('hidden')
  input!.value = ''
  render('')
  input!.focus()
}

export function closePalette() {
  overlay?.classList.add('hidden')
}
