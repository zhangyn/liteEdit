import { activeTab, store } from './state'
import { newFile } from './tabs'
import { toast } from './toast'

export interface FilterOptions {
  pattern: string
  caseSensitive: boolean
  regex: boolean
  invert: boolean
}

/** 按行筛选文本(纯函数,便于测试复用) */
export function filterLines(
  text: string,
  opts: FilterOptions,
): { matched: string; total: number; hits: number; error?: string } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let re: RegExp | null = null
  if (opts.regex) {
    try {
      re = new RegExp(opts.pattern, opts.caseSensitive ? '' : 'i')
    } catch (e) {
      return { matched: '', total: lines.length, hits: 0, error: e instanceof Error ? e.message : String(e) }
    }
  }
  const needle = opts.caseSensitive ? opts.pattern : opts.pattern.toLowerCase()
  const out: string[] = []
  for (const line of lines) {
    const hit = re ? re.test(line) : (opts.caseSensitive ? line : line.toLowerCase()).includes(needle)
    if (opts.invert ? !hit : hit) out.push(line)
  }
  return { matched: out.join('\n'), total: lines.length, hits: out.length }
}

/** 打开"按行筛选(日志)"对话框 */
export function openFilterDialog() {
  const t = activeTab()
  if (!t || t.hex) {
    toast('请先打开一个文本标签')
    return
  }
  const view = store.view!
  const sel = view.state.selection.main
  const useSel = !sel.empty
  const sourceText = useSel ? view.state.doc.sliceString(sel.from, sel.to) : view.state.doc.toString()

  const layer = document.getElementById('modal-layer')!
  layer.innerHTML = ''
  const mask = document.createElement('div')
  mask.className = 'modal-mask'
  const box = document.createElement('div')
  box.className = 'modal-box'
  box.style.minWidth = '380px'
  box.innerHTML = `
    <div class="modal-msg">按行筛选(${useSel ? '选区' : t.name}，共 ${sourceText.split('\n').length} 行)</div>
    <input id="flt-pattern" placeholder="输入关键词或正则表达式" style="width:100%;box-sizing:border-box;margin-bottom:8px;padding:6px 8px;font:inherit;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);outline:none">
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:8px;font-size:12px;color:var(--fg-dim)">
      <label><input type="checkbox" id="flt-case"> 区分大小写</label>
      <label><input type="checkbox" id="flt-regex"> 正则表达式</label>
      <label><input type="checkbox" id="flt-invert"> 排除匹配行(反选)</label>
    </div>
    <div id="flt-preview" style="font-size:12px;color:var(--accent);margin-bottom:12px;min-height:16px"></div>
    <div class="modal-btns">
      <button id="flt-cancel">取消</button>
      <button id="flt-copy">复制结果</button>
      <button id="flt-open" class="primary">在新标签打开</button>
    </div>`
  mask.appendChild(box)
  layer.appendChild(mask)
  layer.classList.add('visible')

  const input = box.querySelector('#flt-pattern') as HTMLInputElement
  const caseEl = box.querySelector('#flt-case') as HTMLInputElement
  const regexEl = box.querySelector('#flt-regex') as HTMLInputElement
  const invertEl = box.querySelector('#flt-invert') as HTMLInputElement
  const previewEl = box.querySelector('#flt-preview') as HTMLDivElement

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

  const compute = () => {
    if (!input.value) {
      previewEl.textContent = '请输入筛选条件'
      return null
    }
    const res = filterLines(sourceText, {
      pattern: input.value,
      caseSensitive: caseEl.checked,
      regex: regexEl.checked,
      invert: invertEl.checked,
    })
    if (res.error) {
      previewEl.textContent = `正则无效: ${res.error}`
      return null
    }
    previewEl.textContent = `共 ${res.total} 行，命中 ${res.hits} 行`
    return res
  }

  input.addEventListener('input', compute)
  caseEl.addEventListener('change', compute)
  regexEl.addEventListener('change', compute)
  invertEl.addEventListener('change', compute)
  box.addEventListener('keydown', (e) => e.stopPropagation())

  box.querySelector('#flt-cancel')!.addEventListener('click', close)
  box.querySelector('#flt-copy')!.addEventListener('click', () => {
    const res = compute()
    if (!res) return
    void navigator.clipboard.writeText(res.matched).then(() => {
      toast(`已复制 ${res.hits} 行到剪贴板`)
      close()
    })
  })
  const openInTab = () => {
    const res = compute()
    if (!res) return
    close()
    newFile(`${t.name.replace(/\.[^.]+$/, '')}-筛选.txt`, res.matched)
    toast(`已提取 ${res.hits} 行到新标签`)
  }
  box.querySelector('#flt-open')!.addEventListener('click', openInTab)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') openInTab()
  })
  input.focus()
  compute()
}
