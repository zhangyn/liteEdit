import { activeTab, store } from './state'

export interface OutlineSymbol {
  name: string
  kind: 'heading' | 'class' | 'fn' | 'table' | 'key'
  line: number
  level: number
}

/** 轻量正则提取当前文件大纲符号(函数/类/标题/SQL表/配置键) */
export function extractOutline(text: string, filename: string): OutlineSymbol[] {
  const ext = (filename.split('.').pop() ?? '').toLowerCase()
  const lines = text.split('\n')
  const out: OutlineSymbol[] = []

  if (ext === 'md' || ext === 'markdown') {
    for (let i = 0; i < lines.length; i++) {
      const m = /^(#{1,6})\s+(.+?)\s*#*$/.exec(lines[i])
      if (m) out.push({ name: m[2].trim(), kind: 'heading', line: i + 1, level: m[1].length - 1 })
    }
    return out
  }

  if (ext === 'sql') {
    const re = /^\s*(?:CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|PROCEDURE|FUNCTION|TRIGGER|INDEX)|WITH)\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"[\w.]+/i
    for (let i = 0; i < lines.length; i++) {
      const m = re.exec(lines[i])
      if (m) {
        const label = lines[i].trim().replace(/\s+/g, ' ').slice(0, 64)
        out.push({ name: label, kind: 'table', line: i + 1, level: 0 })
      }
    }
    return out
  }

  if (ext === 'json' || ext === 'yaml' || ext === 'yml' || ext === 'toml' || ext === 'ini' || ext === 'cfg' || ext === 'conf') {
    for (let i = 0; i < lines.length && out.length < 500; i++) {
      const l = lines[i]
      const m = /^(\s{0,4})"([^"]+)"\s*:/.exec(l) || /^(\s{0,4})\[([^\]]+)\]/.exec(l) || /^(\s{0,4})([A-Za-z0-9_.-]+)\s*[:=]/.exec(l)
      if (m) {
        const indent = m[1].length
        out.push({ name: m[2], kind: 'key', line: i + 1, level: indent >= 2 ? 1 : 0 })
      }
    }
    return out
  }

  // 通用代码语言(JS/TS/Java/C/C++/C#/Py/Rust/Go/PHP/Shell…)
  for (let i = 0; i < lines.length && out.length < 500; i++) {
    const l = lines[i]
    const trimmed = l.trim()
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('#')) continue
    let m: RegExpExecArray | null
    if ((m = /^\s*(?:(?:export|default|public|private|protected|internal|static|final|abstract|sealed|data|partial)\s+)*(?:class|interface|enum|struct|trait|impl|record)\s+([A-Za-z_]\w*)/.exec(l))) {
      out.push({ name: m[1], kind: 'class', line: i + 1, level: 0 })
    } else if ((m = /^\s*(?:export\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_]\w*)\s*\(/.exec(l))) {
      out.push({ name: m[1] + '()', kind: 'fn', line: i + 1, level: 0 })
    } else if ((m = /^\s*(?:export\s+)?(?:const|let)\s+([A-Za-z_]\w*)\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>/.exec(l))) {
      out.push({ name: m[1] + '()', kind: 'fn', line: i + 1, level: 0 })
    } else if ((m = /^\s*(?:pub\s+(?:\([^)]*\)\s+)?)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/.exec(l))) {
      out.push({ name: m[1] + '()', kind: 'fn', line: i + 1, level: 0 })
    } else if ((m = /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*\(/.exec(l))) {
      out.push({ name: m[1] + '()', kind: 'fn', line: i + 1, level: 0 })
    } else if ((m = /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(l))) {
      const indent = l.length - l.trimStart().length
      out.push({ name: m[1] + '()', kind: 'fn', line: i + 1, level: indent > 0 ? 1 : 0 })
    } else if ((m = /^\s*(?:(?:public|private|protected|static|final|override|virtual|async|synchronized)\s+)+(?:[\w<>[\],?.]+\s+)?([A-Za-z_]\w*)\s*\([^;]*\)\s*(?:throws\s+[\w,\s]+)?\{/.exec(l))) {
      if (!/^(if|for|while|switch|catch|return|new)$/.test(m[1])) {
        out.push({ name: m[1] + '()', kind: 'fn', line: i + 1, level: 1 })
      }
    }
  }
  return out
}

let timer: ReturnType<typeof setTimeout> | undefined

export function refreshOutlineNow() {
  const box = document.getElementById('outline-tree')
  if (!box || document.getElementById('outline-pane')?.classList.contains('hidden')) return
  const t = activeTab()
  box.innerHTML = ''
  if (!t || t.hex) {
    box.innerHTML = '<div class="outline-empty">当前标签无符号大纲</div>'
    return
  }
  const doc = store.view!.state.doc
  const syms = extractOutline(doc.toString(), t.name)
  if (!syms.length) {
    box.innerHTML = '<div class="outline-empty">未识别到符号(支持代码/Markdown/SQL/JSON/YAML)</div>'
    return
  }
  const icons: Record<OutlineSymbol['kind'], string> = {
    heading: 'H',
    class: 'C',
    fn: 'ƒ',
    table: 'T',
    key: 'K',
  }
  const frag = document.createDocumentFragment()
  for (const s of syms) {
    const row = document.createElement('div')
    row.className = `outline-node kind-${s.kind}`
    row.style.paddingLeft = `${10 + Math.min(s.level, 5) * 12}px`
    row.title = `第 ${s.line} 行: ${s.name}`
    const badge = document.createElement('span')
    badge.className = `o-badge o-${s.kind}`
    badge.textContent = icons[s.kind]
    const label = document.createElement('span')
    label.className = 'o-name'
    label.textContent = s.name
    const ln = document.createElement('span')
    ln.className = 'o-line'
    ln.textContent = `:${s.line}`
    row.append(badge, label, ln)
    row.addEventListener('click', () => {
      const v = store.view
      if (!v) return
      const l = v.state.doc.line(Math.max(1, Math.min(s.line, v.state.doc.lines)))
      v.dispatch({ selection: { anchor: l.from }, scrollIntoView: true })
      v.focus()
    })
    frag.appendChild(row)
  }
  box.appendChild(frag)
}

export function scheduleOutlineRefresh() {
  clearTimeout(timer)
  timer = setTimeout(refreshOutlineNow, 250)
}
