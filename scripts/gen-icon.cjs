// 生成 LiteEdit 应用图标:收敛的"文档"字形(浅色主题下不扎眼,和记事本一样只是张纸)
// 无彩色底块,浅灰纸面 + 细描边 + 低饱和文字行
// 2x 超采样抗锯齿,输出 1024x1024 PNG(透明背景)
const zlib = require('zlib')
const fs = require('fs')

const SIZE = Number(process.env.ICON_SIZE) || 1024
const SS = Math.max(2, Math.ceil(2048 / SIZE)) // 超采样倍数(小尺寸预览时自动提高)
const OUT = process.env.ICON_OUT || 'app-icon.png'
const TILT_DEG = process.env.ICON_TILT !== undefined ? Number(process.env.ICON_TILT) : -8 // 页面倾角(正=顺时针)
const ZOOM = 1.28 // 放大字形让它像其他应用图标一样填满画布(倾斜后四角仍不出界)
const W = SIZE * SS

// ── PNG 编码 ────────────────────────────────────────────
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// ── 形状判定(坐标以 SS 分辨率计)─────────────────────────
function inRoundedRect(px, py, x0, y0, x1, y1, r) {
  if (px < x0 || px > x1 || py < y0 || py > y1) return false
  const cx = Math.max(x0 + r, Math.min(px, x1 - r))
  const cy = Math.max(y0 + r, Math.min(py, y1 - r))
  const dx = px - cx, dy = py - cy
  return dx * dx + dy * dy <= r * r
}

// ── 配色(低饱和、浅灰系)─────────────────────────────────
const paperC = [0xef, 0xf3, 0xf8] // 纸面(比白底略深一点,32px 下也看得出是张纸)
const edgeC = [0xa8, 0xb4, 0xc4]  // 细描边
const foldC = [0xd8, 0xe0, 0xe8]  // 右上折角
const lineC = [0x8f, 0x9f, 0xb2]  // 文字行

const s = (v) => (v * W) / 1024 // 设计坐标(以 1024 为基准)→ 实际像素
const B = 26                // 描边宽度(设计 px)
const PX0 = 300, PX1 = 724, PY0 = 210, PY1 = 830, PR = 26

// 外轮廓(纸面 + 描边)
const inOuter = (x, y) => inRoundedRect(x, y, s(PX0 - B), s(PY0 - B), s(PX1 + B), s(PY1 + B), s(PR + B))
// 纸面内区
const inInner = (x, y) => inRoundedRect(x, y, s(PX0), s(PY0), s(PX1), s(PY1), s(PR))
const inFold = (x, y) =>
  x >= s(PX1 - 80) && x <= s(PX1) && y >= s(PY0) && y <= s(PY0 + 80) &&
  (x - s(PX1 - 80)) + (y - s(PY0)) >= s(80)
const inLine = (x, y, i) => {
  const ys = [s(380), s(486), s(592)]
  const ws = [s(280), s(232), s(184)]
  return inRoundedRect(x, y, s(380), ys[i], s(380) + ws[i], ys[i] + s(30), s(15))
}

// ── 旋转采样:把屏幕像素反旋回"正放"的图标坐标系 ──────────
const CX = 512, CY = 520 // 页面包围盒中心(设计坐标)
const RAD = (TILT_DEG * Math.PI) / 180
const COS = Math.cos(RAD), SIN = Math.sin(RAD)
function unrot(px, py) {
  const dx = (px * 1024) / W - CX
  const dy = (py * 1024) / W - CY
  const rx = (dx * COS + dy * SIN) / ZOOM
  const ry = (-dx * SIN + dy * COS) / ZOOM
  return [((CX + rx) * W) / 1024, ((CY + ry) * W) / 1024]
}

// ── 逐像素渲染 + 2x 下采样 ──────────────────────────────
const out = Buffer.alloc(SIZE * SIZE * 4)
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let r = 0, g = 0, b = 0, a = 0
    for (let sy = 0; sy < SS; sy++) {
      for (let sx = 0; sx < SS; sx++) {
        const [px, py] = unrot(x * SS + sx, y * SS + sy)
        let cr = 0, cg = 0, cb = 0, ca = 0
        if (inOuter(px, py)) {
          if (inInner(px, py)) {
            if (inFold(px, py)) {
              cr = foldC[0]; cg = foldC[1]; cb = foldC[2]
            } else {
              cr = paperC[0]; cg = paperC[1]; cb = paperC[2]
              for (let i = 0; i < 3; i++) if (inLine(px, py, i)) { cr = lineC[0]; cg = lineC[1]; cb = lineC[2] }
            }
          } else {
            cr = edgeC[0]; cg = edgeC[1]; cb = edgeC[2]
          }
          ca = 255
        }
        const alpha = ca / 255
        r += cr * alpha; g += cg * alpha; b += cb * alpha; a += alpha
      }
    }
    const n = SS * SS
    const o = (y * SIZE + x) * 4
    out[o] = Math.round(r / n)
    out[o + 1] = Math.round(g / n)
    out[o + 2] = Math.round(b / n)
    out[o + 3] = Math.round((a / n) * 255)
  }
}

fs.writeFileSync(OUT, encodePNG(SIZE, SIZE, out))
console.log(OUT + ' generated (' + SIZE + 'x' + SIZE + ')')
