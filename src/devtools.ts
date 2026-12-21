import { EditorSelection } from '@codemirror/state'
import { activeTab, isTabReadOnly, store } from './state'
import { newFile } from './tabs'
import { toast } from './toast'

// ── MyBatis / JDBC 日志一键还原可执行 SQL ─────────────────
const NUM_TYPES = new Set([
  'integer', 'int', 'long', 'short', 'byte', 'double', 'float',
  'bigdecimal', 'biginteger', 'number', 'numeric', 'decimal', 'boolean', 'bool',
])

function parseMyBatisParams(paramLine: string): string[] {
  const out: string[] = []
  let i = 0
  const n = paramLine.length
  while (i < n) {
    while (i < n && (paramLine[i] === ' ' || paramLine[i] === '\t')) i++
    if (i >= n) break
    let val = ''
    // 读取值直到遇到 "(Type)," 或行尾
    while (i < n) {
      if (paramLine[i] === '(') {
        const close = paramLine.indexOf(')', i)
        if (close > i) {
          const after = paramLine.slice(close + 1)
          if (after === '' || after.startsWith(',')) {
            const typ = paramLine.slice(i + 1, close).trim().toLowerCase()
            i = close + 1
            if (paramLine[i] === ',') i++
            const trimmed = val.trim()
            if (trimmed.toLowerCase() === 'null') {
              out.push('NULL')
            } else if (NUM_TYPES.has(typ)) {
              out.push(trimmed)
            } else {
              out.push("'" + trimmed.replace(/'/g, "''") + "'")
            }
            val = ''
            break
          }
        }
      }
      val += paramLine[i++]
    }
    if (val.trim()) {
      // 无 (Type) 后缀的兜底参数
      const t = val.trim().replace(/,$/, '')
      if (t.toLowerCase() === 'null') out.push('NULL')
      else if (/^-?\d+(\.\d+)?$/.test(t)) out.push(t)
      else out.push("'" + t.replace(/'/g, "''") + "'")
    }
  }
  return out
}

/** 从 MyBatis Preparing / Parameters 日志还原完整可执行 SQL(支持一段日志内多组语句) */
export function restoreMyBatisSql(logText: string): { sql: string; count: number; error?: string } {
  const lines = logText.replace(/\r\n?/g, '\n').split('\n')
  const sqls: string[] = []
  let pendingSql: string | null = null

  for (const raw of lines) {
    const prepMatch = /Preparing:\s*(.+)$/i.exec(raw)
    if (prepMatch) {
      if (pendingSql) {
        sqls.push(pendingSql.trim().endsWith(';') ? pendingSql.trim() : pendingSql.trim() + ';')
      }
      pendingSql = prepMatch[1].trim()
      continue
    }
    const paramMatch = /Parameters:\s*(.*)$/i.exec(raw)
    if (paramMatch && pendingSql !== null) {
      const params = parseMyBatisParams(paramMatch[1])
      let idx = 0
      // 逐个替换非字符串字面量内的 ?
      let out = ''
      let inQuote = false
      for (let k = 0; k < pendingSql.length; k++) {
        const ch = pendingSql[k]
        if (ch === "'") {
          inQuote = !inQuote
          out += ch
        } else if (ch === '?' && !inQuote) {
          out += idx < params.length ? params[idx] : '?'
          idx++
        } else {
          out += ch
        }
      }
      if (idx !== params.length && params.length > 0) {
        out += ` /* 注意: 占位符 ${idx} 个, 参数 ${params.length} 个 */`
      }
      sqls.push(out.trim().endsWith(';') ? out.trim() : out.trim() + ';')
      pendingSql = null
    }
  }
  if (pendingSql) {
    sqls.push(pendingSql.trim().endsWith(';') ? pendingSql.trim() : pendingSql.trim() + ';')
  }
  if (!sqls.length) {
    return { sql: '', count: 0, error: '未检测到 MyBatis 日志(需包含 Preparing: 与 Parameters: 行)' }
  }
  return { sql: sqls.join('\n\n') + '\n', count: sqls.length }
}

export function actionMyBatisRestore(): boolean {
  const view = store.view
  const tab = activeTab()
  if (!view || !tab || tab.hex) return true
  const sel = view.state.selection.main
  const raw = (!sel.empty ? view.state.doc.sliceString(sel.from, sel.to) : view.state.doc.toString())
  const res = restoreMyBatisSql(raw)
  if (res.error) {
    toast(res.error)
    return true
  }
  newFile('还原SQL.sql', res.sql)
  toast(`已还原 ${res.count} 条 SQL 到新标签`)
  return true
}

// ── JSON 增强:字符串转义/反转义 + 按 Key 字母序排序 ──────
export function jsonEscapeText(text: string): string {
  return JSON.stringify(text).slice(1, -1)
}

export function jsonUnescapeText(text: string): string {
  const trimmed = text.trim()
  try {
    const wrapped = trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed : `"${trimmed}"`
    return JSON.parse(wrapped) as string
  } catch {
    return text.replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\\\/g, '\\')
  }
}

export function sortJsonKeys(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortJsonKeys)
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(val as Record<string, unknown>).sort((a, b) => a.localeCompare(b))) {
      out[k] = sortJsonKeys((val as Record<string, unknown>)[k])
    }
    return out
  }
  return val
}

export function jsonSortKeysText(text: string): string {
  return JSON.stringify(sortJsonKeys(JSON.parse(text)), null, 2) + '\n'
}

// ── 命名风格互转(camel / Pascal / snake / kebab / CONSTANT) ──
export type CaseStyle = 'camel' | 'pascal' | 'snake' | 'kebab' | 'const'

export function splitWords(ident: string): string[] {
  return ident
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_\-./]+/)
    .filter(Boolean)
}

export function convertCase(ident: string, style: CaseStyle): string {
  const words = splitWords(ident)
  if (!words.length) return ident
  const low = words.map((w) => w.toLowerCase())
  if (style === 'camel') return low[0] + low.slice(1).map((w) => w[0].toUpperCase() + w.slice(1)).join('')
  if (style === 'pascal') return low.map((w) => w[0].toUpperCase() + w.slice(1)).join('')
  if (style === 'snake') return low.join('_')
  if (style === 'kebab') return low.join('-')
  return low.join('_').toUpperCase()
}

export function convertCaseInEditor(style: CaseStyle): boolean {
  const view = store.view
  const tab = activeTab()
  if (!view || !tab || tab.hex) return true
  if (isTabReadOnly(tab)) {
    toast('当前标签已锁定只读，请先解锁')
    return true
  }
  const changes: { from: number; to: number; insert: string }[] = []
  for (const r of view.state.selection.ranges) {
    if (!r.empty) {
      const text = view.state.doc.sliceString(r.from, r.to)
      changes.push({ from: r.from, to: r.to, insert: convertCase(text, style) })
    } else {
      const w = view.state.wordAt(r.head)
      if (w) {
        const text = view.state.doc.sliceString(w.from, w.to)
        changes.push({ from: w.from, to: w.to, insert: convertCase(text, style) })
      }
    }
  }
  if (!changes.length) {
    toast('请先选中标识符或将光标置于单词上')
    return true
  }
  view.dispatch({ changes })
  view.focus()
  return true
}

// ── CSV / TSV ↔ Markdown 表格 & JSON 数组 ────────────────
export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/\r\n?/g, '\n').trim()
  if (!clean) return []
  const sep = clean.includes('\t') && !clean.split('\n')[0].includes(',') ? '\t' : ','
  const rows: string[][] = []
  for (const line of clean.split('\n')) {
    if (!line.trim()) continue
    const cells: string[] = []
    let cur = ''
    let inQ = false
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ }
        else if (ch === '"') inQ = false
        else cur += ch
      } else if (ch === '"') {
        inQ = true
      } else if (ch === sep) {
        cells.push(cur.trim())
        cur = ''
      } else {
        cur += ch
      }
    }
    cells.push(cur.trim())
    rows.push(cells)
  }
  return rows
}

export function tableToMarkdown(text: string): string {
  const rows = parseDelimited(text)
  if (rows.length === 0) return text
  const cols = Math.max(...rows.map((r) => r.length))
  const norm = rows.map((r) => Array.from({ length: cols }, (_, i) => (r[i] ?? '').replace(/\|/g, '\\|')))
  const widths = Array.from({ length: cols }, (_, c) => Math.max(3, ...norm.map((r) => r[c].length)))
  const fmtRow = (r: string[]) => '| ' + r.map((c, i) => c.padEnd(widths[i])).join(' | ') + ' |'
  const sep = '| ' + widths.map((w) => '-'.repeat(w)).join(' | ') + ' |'
  return [fmtRow(norm[0]), sep, ...norm.slice(1).map(fmtRow)].join('\n')
}

export function tableToJson(text: string): string {
  const rows = parseDelimited(text)
  if (rows.length < 2) throw new Error('至少需要表头 + 1 行数据')
  const headers = rows[0].map((h, i) => h || `col_${i + 1}`)
  const objs = rows.slice(1).map((r) => {
    const obj: Record<string, string | number> = {}
    headers.forEach((h, i) => {
      const v = r[i] ?? ''
      obj[h] = v !== '' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v
    })
    return obj
  })
  return JSON.stringify(objs, null, 2) + '\n'
}

// ── 颜色值 HEX ↔ RGB 互转 ────────────────────────────────
export function convertColor(s: string): string {
  const t = s.trim()
  const hex6 = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(t)
  if (hex6) {
    return `rgb(${parseInt(hex6[1], 16)}, ${parseInt(hex6[2], 16)}, ${parseInt(hex6[3], 16)})`
  }
  const hex3 = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(t)
  if (hex3) {
    return `rgb(${parseInt(hex3[1] + hex3[1], 16)}, ${parseInt(hex3[2] + hex3[2], 16)}, ${parseInt(hex3[3] + hex3[3], 16)})`
  }
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(t)
  if (rgb) {
    const hx = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0')
    return `#${hx(Number(rgb[1]))}${hx(Number(rgb[2]))}${hx(Number(rgb[3]))}`
  }
  throw new Error('支持 #RRGGBB / #RGB / rgb(r, g, b)')
}

/** 选中多行拆分为每行末尾多光标(批量给多行末尾加分号/逗号) */
export function splitSelectionToCursors(): boolean {
  const view = store.view
  const tab = activeTab()
  if (!view || !tab || tab.hex) return true
  if (isTabReadOnly(tab)) {
    toast('当前标签已锁定只读，请先解锁')
    return true
  }
  const ranges: ReturnType<typeof EditorSelection.cursor>[] = []
  const seen = new Set<number>()
  for (const r of view.state.selection.ranges) {
    const fromL = view.state.doc.lineAt(r.from).number
    const toL = view.state.doc.lineAt(r.to).number
    for (let l = fromL; l <= toL; l++) {
      if (seen.has(l)) continue
      seen.add(l)
      const line = view.state.doc.line(l)
      ranges.push(EditorSelection.cursor(line.to))
    }
  }
  if (ranges.length < 2) {
    toast('请先选中至少 2 行')
    return true
  }
  view.dispatch({ selection: EditorSelection.create(ranges, ranges.length - 1) })
  view.focus()
  toast(`已创建 ${ranges.length} 个行末光标`)
  return true
}
