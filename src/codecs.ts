import { activeTab, isTabReadOnly, store } from './state'
import { newFile } from './tabs'
import { convertColor } from './devtools'
import { toast } from './toast'

/** 对选中文本做变换并替换(空选区提示) */
function replaceSelection(transform: (s: string) => string): boolean {
  const view = store.view
  const tab = activeTab()
  if (!view || !tab || tab.hex) return true
  if (isTabReadOnly(tab)) {
    toast('当前标签已锁定只读，请先解锁')
    return true
  }
  const sel = view.state.selection.main
  const from = Math.min(sel.from, sel.to)
  const to = Math.max(sel.from, sel.to)
  if (from === to) {
    toast('请先选中要转换的内容')
    return true
  }
  const text = view.state.doc.sliceString(from, to)
  let out: string
  try {
    out = transform(text)
  } catch (e) {
    toast(`转换失败:${e instanceof Error ? e.message : e}`)
    return true
  }
  view.dispatch({ changes: { from, to, insert: out } })
  view.focus()
  return true
}

const pad2 = (x: number) => String(x).padStart(2, '0')

/** Unix 时间戳(秒/毫秒自动识别)→ yyyy-MM-dd HH:mm:ss */
export function tsToDate(): boolean {
  return replaceSelection((s) => {
    const num = Number(s.trim())
    if (!Number.isFinite(num) || num <= 0) throw new Error('请选中 Unix 时间戳数字')
    const ms = s.trim().length >= 13 ? num : num * 1000
    const d = new Date(ms)
    if (isNaN(d.getTime())) throw new Error('无效时间戳')
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
  })
}

/** 日期(yyyy-MM-dd [HH:mm:ss])→ Unix 时间戳(秒) */
export function dateToTs(): boolean {
  return replaceSelection((s) => {
    const t = s.trim().replace(/-/g, '/')
    let d = new Date(t)
    if (isNaN(d.getTime())) d = new Date(Number(s.trim()))
    if (isNaN(d.getTime())) throw new Error('无法解析日期,支持 yyyy-MM-dd HH:mm:ss')
    return String(Math.floor(d.getTime() / 1000))
  })
}

function b64encode(s: string): string {
  const bytes = new TextEncoder().encode(s)
  let bin = ''
  const CH = 0x8000
  for (let i = 0; i < bytes.length; i += CH) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CH))
  }
  return btoa(bin)
}

function b64decode(s: string): string {
  const bin = atob(s.trim())
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

/** 非 ASCII 字符转 \uXXXX(保留 ASCII 可打印字符与换行) */
export function unicodeEscape(s: string): string {
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i)
    if (code > 0x7f) {
      out += '\\u' + code.toString(16).padStart(4, '0')
    } else {
      out += s[i]
    }
  }
  return out
}

/** \uXXXX 还原为 Unicode 字符 */
export function unicodeUnescape(s: string): string {
  return s.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
}

function b64urlDecode(part: string): string {
  let b = part.trim().replace(/-/g, '+').replace(/_/g, '/')
  while (b.length % 4 !== 0) b += '='
  const bin = atob(b)
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

/** JWT 解码并在新标签展示格式化 Header / Payload(不破坏原 Token) */
export function jwtDecode(): boolean {
  const view = store.view
  const tab = activeTab()
  if (!view || !tab || tab.hex) return true
  const sel = view.state.selection.main
  const raw = (!sel.empty ? view.state.doc.sliceString(sel.from, sel.to) : view.state.doc.toString()).trim()
  const token = raw.replace(/^Bearer\s+/i, '').split(/\s+/)[0]
  const parts = token.split('.')
  if (parts.length < 2) {
    toast('无效 JWT:需要至少包含 Header.Payload 两段')
    return true
  }
  try {
    const header = JSON.stringify(JSON.parse(b64urlDecode(parts[0])), null, 2)
    const payloadObj = JSON.parse(b64urlDecode(parts[1])) as Record<string, unknown>
    const payload = JSON.stringify(payloadObj, null, 2)
    const tsLines: string[] = []
    for (const [k, label] of [['iat', '签发(iat)'], ['nbf', '生效(nbf)'], ['exp', '过期(exp)']] as const) {
      const v = payloadObj[k]
      if (typeof v === 'number') {
        const d = new Date(v * 1000)
        tsLines.push(`// ${label}: ${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`)
      }
    }
    const out =
      `// Header\n${header}\n\n` +
      `// Payload\n${payload}\n` +
      (tsLines.length ? `\n${tsLines.join('\n')}\n` : '')
    newFile('JWT-解码.txt', out)
    toast('JWT 解码已在新标签打开')
  } catch (e) {
    toast(`JWT 解码失败:${e instanceof Error ? e.message : e}`)
  }
  return true
}

// ── 纯 TS MD5(RFC 1321) + SHA-256(优先 Web Crypto,降级纯 TS) ──
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
]
const MD5_K = new Uint32Array(64)
for (let i = 0; i < 64; i++) MD5_K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0

export function md5Hex(bytes: Uint8Array): string {
  const origLen = bytes.length
  const padLen = ((origLen + 8) >>> 6) + 1
  const buf = new Uint8Array(padLen * 64)
  buf.set(bytes)
  buf[origLen] = 0x80
  const dv = new DataView(buf.buffer)
  const bitLen = origLen * 8
  dv.setUint32(buf.length - 8, bitLen >>> 0, true)
  dv.setUint32(buf.length - 4, Math.floor(bitLen / 0x100000000) >>> 0, true)

  let a0 = 0x67452301
  let b0 = 0xefcdab89
  let c0 = 0x98badcfe
  let d0 = 0x10325476
  const M = new Uint32Array(16)
  for (let off = 0; off < buf.length; off += 64) {
    for (let j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true)
    let A = a0, B = b0, C = c0, D = d0
    for (let i = 0; i < 64; i++) {
      let F: number, g: number
      if (i < 16) { F = (B & C) | (~B & D); g = i }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15 }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15 }
      else { F = C ^ (B | ~D); g = (7 * i) & 15 }
      const tmp = (A + F + MD5_K[i] + M[g]) >>> 0
      A = D
      D = C
      C = B
      const rot = MD5_S[i]
      B = (B + (((tmp << rot) | (tmp >>> (32 - rot))) >>> 0)) >>> 0
    }
    a0 = (a0 + A) >>> 0
    b0 = (b0 + B) >>> 0
    c0 = (c0 + C) >>> 0
    d0 = (d0 + D) >>> 0
  }
  const out = new Uint8Array(16)
  const odv = new DataView(out.buffer)
  odv.setUint32(0, a0, true)
  odv.setUint32(4, b0, true)
  odv.setUint32(8, c0, true)
  odv.setUint32(12, d0, true)
  return Array.from(out, (b) => b.toString(16).padStart(2, '0')).join('')
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource)
    return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  throw new Error('当前环境不支持 SHA-256')
}

/** 计算选区(空选区则计算整篇文档)的 MD5 与 SHA-256 并弹窗展示 */
export async function showHashDialog(): Promise<boolean> {
  const view = store.view
  const tab = activeTab()
  if (!view || !tab || tab.hex) return true
  const sel = view.state.selection.main
  const scope = sel.empty ? '全文' : '选区'
  const text = sel.empty ? view.state.doc.toString() : view.state.doc.sliceString(sel.from, sel.to)
  const bytes = new TextEncoder().encode(text)
  const md5 = md5Hex(bytes)
  let sha256 = ''
  try {
    sha256 = await sha256Hex(bytes)
  } catch (e) {
    sha256 = `计算失败: ${e instanceof Error ? e.message : e}`
  }

  const layer = document.getElementById('modal-layer')!
  layer.innerHTML = ''
  const mask = document.createElement('div')
  mask.className = 'modal-mask'
  const box = document.createElement('div')
  box.className = 'modal-box'
  box.style.minWidth = '440px'
  box.innerHTML = `
    <div class="modal-msg">哈希校验(${scope}，${bytes.length} 字节)</div>
    <div style="margin-bottom:10px">
      <div style="font-size:12px;color:var(--fg-dim);margin-bottom:4px">MD5</div>
      <div style="display:flex;gap:6px;align-items:center">
        <input id="hash-md5" readonly value="${md5}" style="flex:1;font-family:var(--font-mono);font-size:12px;padding:5px 8px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);user-select:text">
        <button id="copy-md5" class="diff-btn">复制</button>
      </div>
    </div>
    <div style="margin-bottom:14px">
      <div style="font-size:12px;color:var(--fg-dim);margin-bottom:4px">SHA-256</div>
      <div style="display:flex;gap:6px;align-items:center">
        <input id="hash-sha" readonly value="${sha256}" style="flex:1;font-family:var(--font-mono);font-size:12px;padding:5px 8px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);user-select:text">
        <button id="copy-sha" class="diff-btn">复制</button>
      </div>
    </div>
    <div class="modal-btns">
      <button id="hash-close" class="primary">关闭</button>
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
  box.querySelector('#hash-close')!.addEventListener('click', close)
  box.querySelector('#copy-md5')!.addEventListener('click', () => {
    void navigator.clipboard.writeText(md5).then(() => toast('已复制 MD5'))
  })
  box.querySelector('#copy-sha')!.addEventListener('click', () => {
    void navigator.clipboard.writeText(sha256).then(() => toast('已复制 SHA-256'))
  })
  return true
}

export const codecActions: Record<string, () => boolean | Promise<boolean>> = {
  codec_ts_to_date: tsToDate,
  codec_date_to_ts: dateToTs,
  codec_b64_encode: () => replaceSelection(b64encode),
  codec_b64_decode: () => replaceSelection(b64decode),
  codec_url_encode: () => replaceSelection(encodeURIComponent),
  codec_url_decode: () => replaceSelection(decodeURIComponent),
  codec_unicode_escape: () => replaceSelection(unicodeEscape),
  codec_unicode_unescape: () => replaceSelection(unicodeUnescape),
  codec_color_convert: () => replaceSelection(convertColor),
  codec_jwt_decode: jwtDecode,
  codec_hash: showHashDialog,
}
