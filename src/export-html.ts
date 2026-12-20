import { save as saveDialog } from '@tauri-apps/plugin-dialog'
import type { Language } from '@codemirror/language'
import { highlightCode, tagHighlighter, tags as t } from '@lezer/highlight'
import { activeTab, settings, store } from './state'
import { ipc } from './ipc'
import { toast } from './toast'

const codeHighlighter = tagHighlighter([
  { tag: t.keyword, class: 'kw' },
  { tag: [t.comment, t.docComment], class: 'cm' },
  { tag: [t.string, t.special(t.string), t.regexp], class: 'st' },
  { tag: [t.number, t.bool, t.null, t.atom], class: 'nm' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.variableName)], class: 'fn' },
  { tag: [t.typeName, t.className, t.namespace], class: 'tp' },
  { tag: [t.propertyName, t.attributeName, t.labelName], class: 'pr' },
  { tag: [t.tagName], class: 'kw' },
  { tag: [t.operator, t.operatorKeyword], class: 'op' },
  { tag: [t.meta, t.processingInstruction], class: 'mt' },
  { tag: [t.heading, t.strong], class: 'hd' },
  { tag: t.emphasis, class: 'em' },
  { tag: [t.link, t.url], class: 'lk' },
  { tag: [t.invalid], class: 'iv' },
])

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function highlightCssRules(classes: Set<string>): string {
  const rules: string[] = []
  if (classes.has('kw')) rules.push('.kw{color:var(--kw)}')
  if (classes.has('cm')) rules.push('.cm{color:var(--cm);font-style:italic}')
  if (classes.has('st')) rules.push('.st{color:var(--st)}')
  if (classes.has('nm')) rules.push('.nm{color:var(--nm)}')
  if (classes.has('fn')) rules.push('.fn{color:var(--fn)}')
  if (classes.has('tp')) rules.push('.tp{color:var(--tp)}')
  if (classes.has('pr')) rules.push('.pr{color:var(--pr)}')
  if (classes.has('op')) rules.push('.op{color:var(--op)}')
  if (classes.has('mt')) rules.push('.mt{color:var(--mt)}')
  if (classes.has('hd')) rules.push('.hd{color:var(--kw);font-weight:bold}')
  if (classes.has('em')) rules.push('.em{font-style:italic}')
  if (classes.has('lk')) rules.push('.lk{color:var(--st);text-decoration:underline}')
  if (classes.has('iv')) rules.push('.iv{color:var(--iv)}')
  return rules.join('')
}

/** 将代码按 CM 语言解析树渲染为逐行 <tr> 片段(供导出 HTML 与原生打印共用) */
export function renderHighlightedRows(
  code: string,
  lang: Language | undefined,
  withLineNumbers: boolean,
): { rowsHtml: string; classes: Set<string>; lineCount: number } {
  const classes = new Set<string>()
  let rowsHtml = ''
  let lineCount = 0

  if (lang) {
    const tree = lang.parser.parse(code)
    let lineNo = 1
    let curLine = ''
    const flushLine = () => {
      lineCount = lineNo
      rowsHtml += withLineNumbers
        ? `<tr><td class="ln">${lineNo++}</td><td class="cd">${curLine || ' '}</td></tr>\n`
        : `<tr><td class="cd">${curLine || ' '}</td></tr>\n`
      curLine = ''
    }
    highlightCode(
      code,
      tree,
      codeHighlighter,
      (text, cls) => {
        const parts = text.split('\n')
        for (let i = 0; i < parts.length; i++) {
          if (i > 0) flushLine()
          const seg = parts[i]
          if (!seg) continue
          if (cls) {
            cls.split(/\s+/).forEach((c) => c && classes.add(c))
            curLine += `<span class="${cls}">${escHtml(seg)}</span>`
          } else {
            curLine += escHtml(seg)
          }
        }
      },
      () => flushLine(),
    )
    flushLine()
  } else {
    const lines = code.split('\n')
    lineCount = lines.length
    rowsHtml = lines
      .map((l, i) =>
        withLineNumbers
          ? `<tr><td class="ln">${i + 1}</td><td class="cd">${escHtml(l) || ' '}</td></tr>`
          : `<tr><td class="cd">${escHtml(l) || ' '}</td></tr>`,
      )
      .join('\n')
  }
  return { rowsHtml, classes, lineCount }
}

/** 将代码按当前 CM 语言解析树渲染为带配色的独立 HTML */
export function renderHighlightedHtml(code: string, tabName: string, dark: boolean): string {
  const t = activeTab()
  const { rowsHtml, classes } = renderHighlightedRows(code, t?.langSupport?.language, true)

  const vars = dark
    ? `--bg:#1e1e1e;--gut:#232323;--fg:#d4d4d4;--dim:#858585;--bd:#3c3c3c;--kw:#569cd6;--cm:#6a9955;--st:#ce9178;--nm:#b5cea8;--fn:#dcdcaa;--tp:#4ec9b0;--pr:#9cdcfe;--op:#d4d4d4;--mt:#c586c0;--iv:#f85149;`
    : `--bg:#ffffff;--gut:#f6f8fa;--fg:#1f2328;--dim:#6e7781;--bd:#d8dee4;--kw:#cf222e;--cm:#6a737d;--st:#0a3069;--nm:#0550ae;--fn:#8250df;--tp:#953800;--pr:#0550ae;--op:#57606a;--mt:#57606a;--iv:#f00;`

  const rules = highlightCssRules(classes)

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${escHtml(tabName)}</title>
<style>:root{${vars}}body{margin:0;background:var(--bg);color:var(--fg);font-family:Consolas,'Cascadia Mono',monospace;font-size:13px;line-height:1.55}
table{border-collapse:collapse;width:100%}td{vertical-align:top;padding:0 12px 0 8px}.ln{width:1%;text-align:right;color:var(--dim);background:var(--gut);border-right:1px solid var(--bd);user-select:none;white-space:nowrap}.cd{white-space:pre}${rules}</style>
</head><body><table>${rowsHtml}</table></body></html>`
}

/** 导出带语法高亮的独立 HTML 文件(选区或整篇) */
export async function exportHighlightedHtml(copyRich = false): Promise<boolean> {
  const view = store.view
  const tab = activeTab()
  if (!view || !tab || tab.hex) return true
  const sel = view.state.selection.main
  const useSel = !sel.empty
  const code = useSel ? view.state.doc.sliceString(sel.from, sel.to) : view.state.doc.toString()
  const html = renderHighlightedHtml(code, tab.name, settings.theme === 'dark')

  if (copyRich) {
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([code], { type: 'text/plain' }),
          }),
        ])
        toast('已复制高亮富文本(可直接粘贴到 Word / 飞书 / 邮件)')
        return true
      }
    } catch { /* 降级到保存文件 */ }
  }

  const base = tab.name.replace(/\.[^.]+$/, '') + '.html'
  const target = await saveDialog({
    defaultPath: tab.path ? tab.path.replace(/\.[^.]+$/, '.html') : base,
    title: '导出为高亮 HTML',
    filters: [{ name: 'HTML 文件', extensions: ['html', 'htm'] }],
  })
  if (!target) return true
  await ipc.writeText(target, html, 'utf-8', false)
  toast(`已导出高亮 HTML: ${target}`)
  return true
}
