import type { Language } from '@codemirror/language'
import { activeTab, settings, store } from './state'
import { highlightCssRules, renderHighlightedRows } from './export-html'
import { toast } from './toast'

export interface PrintOptions {
  scope: 'all' | 'selection'
  lineNumbers: boolean
  highlight: boolean
  lightPalette: boolean
  wrap: boolean
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function formatStamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 构建打印舞台内容(支持代码语法着色、行号、选区范围、十六进制只读视图) */
export function buildPrintContent(
  tabName: string,
  tabPath: string | null,
  code: string,
  lang: Language | undefined,
  opts: PrintOptions,
  isPlainText = false,
): { html: string; css: string; lineCount: number } {
  const { rowsHtml, classes, lineCount } = renderHighlightedRows(
    code,
    opts.highlight && !isPlainText ? lang : undefined,
    opts.lineNumbers && !isPlainText,
  )
  const scopeLabel = opts.scope === 'selection' ? '选区' : '全文'
  const meta = isPlainText
    ? `十六进制视图 · ${formatStamp()}`
    : `${scopeLabel}共 ${lineCount} 行 · ${formatStamp()}`
  const header = `<div class="print-header"><div class="print-title">${escHtml(tabName)}</div><div class="print-meta">${escHtml(tabPath ? tabPath + ' · ' + meta : meta)}</div></div>`
  const wrapCls = opts.wrap ? ' print-wrap' : ' print-nowrap'
  const html = `${header}<table class="print-table${wrapCls}"><tbody>${rowsHtml}</tbody></table>`
  const css = highlightCssRules(classes)
  return { html, css, lineCount }
}

let savedTitle: string | null = null

/** 清理打印舞台并恢复窗口标题 */
export function cleanupPrintStage() {
  const stage = document.getElementById('print-stage')
  if (stage) {
    stage.innerHTML = ''
    stage.className = ''
  }
  const st = document.getElementById('print-dynamic-style')
  if (st) st.textContent = ''
  if (savedTitle !== null) {
    document.title = savedTitle
    savedTitle = null
  }
}

/** 渲染打印舞台并调起系统原生打印(支持物理打印与另存为 PDF) */
export function executePrint(opts?: Partial<PrintOptions>, skipNativeCall = false): boolean {
  const tab = activeTab()
  if (!tab) {
    toast('请先打开一个文件')
    return false
  }
  const cfg: PrintOptions = {
    scope: opts?.scope ?? 'all',
    lineNumbers: opts?.lineNumbers ?? true,
    highlight: opts?.highlight ?? true,
    lightPalette: opts?.lightPalette ?? true,
    wrap: opts?.wrap ?? true,
  }

  let code = ''
  let lang: Language | undefined
  let isPlainText = false

  if (tab.hex) {
    isPlainText = true
    code = document.getElementById('hexview-pre')?.textContent ?? ''
  } else {
    const view = store.view
    if (!view) return false
    const sel = view.state.selection.main
    const useSel = cfg.scope === 'selection' && !sel.empty
    code = useSel ? view.state.doc.sliceString(sel.from, sel.to) : view.state.doc.toString()
    lang = tab.langSupport?.language
  }

  const { html, css, lineCount } = buildPrintContent(tab.name, tab.path, code, lang, cfg, isPlainText)
  const stage = document.getElementById('print-stage')
  if (!stage) return false

  cleanupPrintStage()
  stage.className = cfg.lightPalette ? 'print-light' : 'print-dark'
  stage.innerHTML = html
  let styleEl = document.getElementById('print-dynamic-style')
  if (!styleEl) {
    styleEl = document.createElement('style')
    styleEl.id = 'print-dynamic-style'
    document.head.appendChild(styleEl)
  }
  styleEl.textContent = css

  if (!skipNativeCall) {
    savedTitle = document.title
    document.title = tab.name
    const onAfter = () => {
      cleanupPrintStage()
      store.view?.focus()
    }
    window.addEventListener('afterprint', onAfter, { once: true })
    // 等待两帧确保打印舞台完成排版后再调起 WebView2 原生打印预览
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.print()
      })
    })
  }
  void lineCount
  return true
}

/** 打开打印 / 导出 PDF 选项对话框 */
export function openPrintDialog() {
  const tab = activeTab()
  if (!tab) {
    toast('请先打开一个文件')
    return
  }
  const view = store.view
  const sel = !tab.hex && view ? view.state.selection.main : null
  const hasSel = !!sel && !sel.empty
  const totalLines = tab.hex
    ? (document.getElementById('hexview-pre')?.textContent ?? '').split('\n').length
    : (view?.state.doc.lines ?? 0)
  const selLines = hasSel && view
    ? view.state.doc.lineAt(sel!.to).number - view.state.doc.lineAt(sel!.from).number + 1
    : 0

  const layer = document.getElementById('modal-layer')!
  layer.innerHTML = ''
  const mask = document.createElement('div')
  mask.className = 'modal-mask'
  const box = document.createElement('div')
  box.className = 'modal-box'
  box.style.minWidth = '360px'
  box.innerHTML = `
    <div class="modal-msg" style="margin-bottom:12px">打印 / 导出 PDF — <b>${escHtml(tab.name)}</b></div>
    <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px;font-size:13px">
      ${
        hasSel
          ? `<div style="display:flex;gap:14px;align-items:center">
              <span style="color:var(--fg-dim)">范围：</span>
              <label><input type="radio" name="pr-scope" value="selection" checked> 当前选区(${selLines} 行)</label>
              <label><input type="radio" name="pr-scope" value="all"> 整篇文档(${totalLines} 行)</label>
            </div>`
          : `<div style="color:var(--fg-dim);font-size:12px">打印范围：整篇文档（共 ${totalLines} 行）</div>`
      }
      <label><input type="checkbox" id="pr-ln" checked${tab.hex ? ' disabled' : ''}> 显示行号</label>
      <label><input type="checkbox" id="pr-hl" checked${tab.hex ? ' disabled' : ''}> 语法着色</label>
      <label><input type="checkbox" id="pr-light" checked> 浅色省墨配色(推荐，深色主题也输出白底黑字)</label>
      <label><input type="checkbox" id="pr-wrap" checked> 长行自动换行(防止右侧代码被裁切)</label>
    </div>
    <div style="font-size:12px;color:var(--fg-dim);margin-bottom:14px;line-height:1.5">
      点击确定将调起系统打印预览窗口；目标打印机选择「另存为 PDF / Microsoft Print to PDF」即可直接导出 PDF。
    </div>
    <div class="modal-btns">
      <button id="pr-cancel">取消</button>
      <button id="pr-go" class="primary">打印 / 导出 PDF</button>
    </div>`
  mask.appendChild(box)
  layer.appendChild(mask)
  layer.classList.add('visible')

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
  mask.addEventListener('mousedown', (e) => { if (e.target === mask) close() })
  box.querySelector('#pr-cancel')!.addEventListener('click', close)
  box.querySelector('#pr-go')!.addEventListener('click', () => {
    const scopeEl = box.querySelector('input[name="pr-scope"]:checked') as HTMLInputElement | null
    const scope = (scopeEl?.value === 'selection' ? 'selection' : 'all') as 'all' | 'selection'
    const lineNumbers = (box.querySelector('#pr-ln') as HTMLInputElement).checked
    const highlight = (box.querySelector('#pr-hl') as HTMLInputElement).checked
    const lightPalette = (box.querySelector('#pr-light') as HTMLInputElement).checked
    const wrap = (box.querySelector('#pr-wrap') as HTMLInputElement).checked
    close()
    executePrint({ scope, lineNumbers, highlight, lightPalette, wrap })
  })
  void settings
}
