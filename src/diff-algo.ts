/**
 * 行级 diff 纯算法(不依赖 DOM / 全局状态,便于单测)。
 * 先剪掉公共前后缀,再对中间段做 LCS(动态规划)求最短编辑序列;
 * 中间段规模过大时退化为按行号对位比较(常见于整体重排/超大文件),避免卡死 UI。
 */

export type DiffKind = 'eq' | 'del' | 'ins'

export interface DiffRow {
  kind: DiffKind
  text: string
  /** 左(基准)侧行号,ins 行没有 */
  a?: number
  /** 右(当前)侧行号,del 行没有 */
  b?: number
}

/** DP 格子数上限(n*m),约 4MB Int32Array */
const DP_BUDGET = 1_000_000

/** 最短编辑序列:a 侧为 del,b 侧为 ins,相同行为 eq */
function lcsRows(a: readonly string[], b: readonly string[]): DiffRow[] {
  const n = a.length
  const m = b.length
  const w = m + 1
  // dp[i][j] = a[i..] 与 b[j..] 的 LCS 长度
  const dp = new Int32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] =
        a[i] === b[j]
          ? dp[(i + 1) * w + j + 1] + 1
          : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1])
    }
  }
  const rows: DiffRow[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ kind: 'eq', text: a[i] })
      i++
      j++
    } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) {
      rows.push({ kind: 'del', text: a[i] })
      i++
    } else {
      rows.push({ kind: 'ins', text: b[j] })
      j++
    }
  }
  while (i < n) rows.push({ kind: 'del', text: a[i++] })
  while (j < m) rows.push({ kind: 'ins', text: b[j++] })
  return rows
}

/** 退化路径:按行号对位,相同即 eq,不同则成对出 del/ins */
function naiveRows(a: readonly string[], b: readonly string[]): DiffRow[] {
  const rows: DiffRow[] = []
  const n = Math.max(a.length, b.length)
  for (let i = 0; i < n; i++) {
    const hasA = i < a.length
    const hasB = i < b.length
    if (hasA && hasB && a[i] === b[i]) {
      rows.push({ kind: 'eq', text: a[i] })
      continue
    }
    if (hasA) rows.push({ kind: 'del', text: a[i] })
    if (hasB) rows.push({ kind: 'ins', text: b[i] })
  }
  return rows
}

/** 两个字符串的行级 diff(行号 1 起) */
export function diffText(aText: string, bText: string): DiffRow[] {
  const A = aText.split('\n')
  const B = bText.split('\n')
  let p = 0
  while (p < A.length && p < B.length && A[p] === B[p]) p++
  let s = 0
  while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) s++

  const aMid = A.slice(p, A.length - s)
  const bMid = B.slice(p, B.length - s)
  let mid: DiffRow[]
  if (aMid.length === 0) mid = bMid.map((text) => ({ kind: 'ins' as const, text }))
  else if (bMid.length === 0) mid = aMid.map((text) => ({ kind: 'del' as const, text }))
  else if (aMid.length * bMid.length <= DP_BUDGET) mid = lcsRows(aMid, bMid)
  else mid = naiveRows(aMid, bMid)

  const rows: DiffRow[] = []
  for (let i = 0; i < p; i++) rows.push({ kind: 'eq', text: A[i] })
  rows.push(...mid)
  for (let i = A.length - s; i < A.length; i++) rows.push({ kind: 'eq', text: A[i] })

  let la = 1
  let lb = 1
  for (const r of rows) {
    if (r.kind !== 'ins') r.a = la++
    if (r.kind !== 'del') r.b = lb++
  }
  return rows
}
