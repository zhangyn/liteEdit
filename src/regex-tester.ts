import { activeTab, store } from './state'
import { newFile } from './tabs'
import { toast } from './toast'

/** 正则表达式实时测试器(弹窗内高亮命中、显示捕获组、一键提取全部匹配) */
export function openRegexTester() {
  const t = activeTab()
  const initSample =
    t && !t.hex && store.view
      ? (() => {
          const s = store.view.state.selection.main
          return !s.empty ? store.view.state.doc.sliceString(s.from, s.to) : store.view.state.doc.toString().slice(0, 4000)
        })()
      : ''

  const layer = document.getElementById('modal-layer')!
  layer.innerHTML = ''
  const mask = document.createElement('div')
  mask.className = 'modal-mask'
  const box = document.createElement('div')
  box.className = 'modal-box'
  box.style.cssText = 'min-width:560px;max-width:720px'
  box.innerHTML = `
    <div class="modal-msg" style="margin-bottom:10px">正则表达式测试器</div>
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px">
      <input id="rx-pat" placeholder="输入正则表达式，例如 (\\w+)@(\\w+\\.\\w+)" style="flex:1;font-family:var(--font-mono);padding:6px 8px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);outline:none">
      <label style="font-size:12px"><input type="checkbox" id="rx-i" checked> i</label>
      <label style="font-size:12px"><input type="checkbox" id="rx-m"> m</label>
      <label style="font-size:12px"><input type="checkbox" id="rx-s"> s</label>
    </div>
    <textarea id="rx-sample" rows="6" placeholder="在此粘贴测试文本…" style="width:100%;box-sizing:border-box;font-family:var(--font-mono);font-size:12px;padding:6px 8px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);outline:none;resize:vertical"></textarea>
    <div id="rx-info" style="font-size:12px;color:var(--fg-dim);margin:8px 0 4px"></div>
    <div id="rx-matches" style="max-height:200px;overflow:auto;border:1px solid var(--border);border-radius:4px;background:var(--bg);font-family:var(--font-mono);font-size:12px"></div>
    <div class="modal-btns" style="margin-top:12px">
      <button id="rx-extract">提取匹配到新标签</button>
      <button id="rx-close" class="primary">关闭</button>
    </div>`
  mask.appendChild(box)
  layer.appendChild(mask)
  layer.classList.add('visible')

  const patEl = box.querySelector('#rx-pat') as HTMLInputElement
  const iEl = box.querySelector('#rx-i') as HTMLInputElement
  const mEl = box.querySelector('#rx-m') as HTMLInputElement
  const sEl = box.querySelector('#rx-s') as HTMLInputElement
  const sampleEl = box.querySelector('#rx-sample') as HTMLTextAreaElement
  const infoEl = box.querySelector('#rx-info') as HTMLDivElement
  const matchesEl = box.querySelector('#rx-matches') as HTMLDivElement
  sampleEl.value = initSample

  let lastMatches: string[] = []

  const close = () => {
    document.removeEventListener('keydown', onEsc, true)
    layer.classList.remove('visible')
    layer.innerHTML = ''
  }
  const onEsc = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
  }
  document.addEventListener('keydown', onEsc, true)
  box.addEventListener('keydown', (e) => e.stopPropagation())
  box.querySelector('#rx-close')!.addEventListener('click', close)
  mask.addEventListener('mousedown', (e) => { if (e.target === mask) close() })

  const run = () => {
    const pat = patEl.value
    const text = sampleEl.value
    lastMatches = []
    if (!pat) {
      infoEl.textContent = '请输入正则表达式'
      matchesEl.innerHTML = ''
      return
    }
    const flags = 'g' + (iEl.checked ? 'i' : '') + (mEl.checked ? 'm' : '') + (sEl.checked ? 's' : '')
    let re: RegExp
    try {
      re = new RegExp(pat, flags)
    } catch (e) {
      infoEl.textContent = `正则错误: ${e instanceof Error ? e.message : e}`
      matchesEl.innerHTML = ''
      return
    }
    const rows: string[] = []
    let m: RegExpExecArray | null
    let guard = 0
    while ((m = re.exec(text)) && guard < 200) {
      guard++
      lastMatches.push(m[0])
      const groups = m
        .slice(1)
        .map((g, idx) => `  $${idx + 1}=${g ?? '(空)'}`)
        .join('  ')
      const pos = m.index
      const div = document.createElement('div')
      div.className = 'rx-hit'
      div.textContent = `#${guard} [${pos}] ${JSON.stringify(m[0])}${groups ? '\n' + groups : ''}`
      rows.push('')
      matchesEl.appendChild(div)
      if (m[0].length === 0) {
        if (re.lastIndex >= text.length) break
        re.lastIndex++
      }
    }
    if (!rows.length) {
      matchesEl.innerHTML = ''
      infoEl.textContent = '无匹配'
    } else {
      infoEl.textContent = `共命中 ${lastMatches.length} 处${lastMatches.length >= 200 ? '(仅展示前 200 条)' : ''}`
    }
  }

  box.querySelector('#rx-extract')!.addEventListener('click', () => {
    run()
    if (!lastMatches.length) {
      toast('暂无匹配结果')
      return
    }
    close()
    newFile('正则提取.txt', lastMatches.join('\n'))
    toast(`已提取 ${lastMatches.length} 条匹配到新标签`)
  })

  patEl.addEventListener('input', run)
  sampleEl.addEventListener('input', run)
  iEl.addEventListener('change', run)
  mEl.addEventListener('change', run)
  sEl.addEventListener('change', run)
  run()
  patEl.focus()
}
