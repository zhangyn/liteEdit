import { store, type EncName, type Eol, type Tab } from './state'
import { activate, getDoc, isDirty, newFile, openPath } from './tabs'
import { ipc } from './ipc'

/** 旧版本把会话存在 localStorage,只用于一次性迁移 */
const LEGACY_KEY = 'litedit.session'
/** 单个草稿上限(字符) */
const DRAFT_MAX = 400_000
/** 整个会话文件的草稿总预算,超出后只保留标签列表 */
const DRAFT_BUDGET = 4_000_000
/** 打字期间写入节流(ms):600ms 的脏检查会频繁调用,不能每次都落盘 */
const WRITE_DELAY = 1200

interface SessTab {
  p?: string
  n?: string
  d?: string
  enc: EncName
  eol: Eol
}

interface Session {
  tabs: SessTab[]
  active: number
}

let timer: ReturnType<typeof setTimeout> | undefined
/** 串行写入链:保证最后落盘的一定是最新快照 */
let chain: Promise<unknown> = Promise.resolve()

function buildSession(): string {
  let budget = DRAFT_BUDGET
  const tabs: SessTab[] = store.tabs.map((t) => {
    const s: SessTab = { enc: t.encoding, eol: t.eol }
    if (t.path) s.p = t.path
    else s.n = t.name
    // 只存脏文档草稿;超出单文件/总预算的跳过,避免会话文件无限膨胀
    if (isDirty(t)) {
      const doc = getDoc(t)
      if (doc.length <= DRAFT_MAX && doc.length <= budget) {
        s.d = doc.toString()
        budget -= doc.length
      }
    }
    return s
  })
  const active = store.tabs.findIndex((t) => t.id === store.activeId)
  return JSON.stringify({ tabs, active } satisfies Session)
}

function writeNow(): Promise<unknown> {
  const payload = buildSession()
  chain = chain.then(() => ipc.writeSession(payload)).catch(() => { /* 会话丢失可接受,不打扰用户 */ })
  return chain
}

/** 标记会话需要落盘(tabs.ts 在标签变化/防抖脏检查时调用,内部节流) */
export function saveSession() {
  clearTimeout(timer)
  timer = setTimeout(() => void writeNow(), WRITE_DELAY)
}

/** 退出前等待落盘,避免最后 1s 内的草稿丢失 */
export async function saveSessionNow(): Promise<void> {
  clearTimeout(timer)
  await writeNow()
}

/** 启动恢复:返回是否恢复了会话 */
export async function restoreSession(): Promise<boolean> {
  let data: Session | null = null
  let legacy = false
  try {
    const raw = await ipc.readSession()
    if (raw) data = JSON.parse(raw) as Session
  } catch { /* 文件损坏/权限异常,按无会话处理 */ }
  if (!data || !data.tabs?.length) {
    // 迁移旧版 localStorage 会话
    try {
      const raw = localStorage.getItem(LEGACY_KEY)
      if (raw) {
        data = JSON.parse(raw) as Session
        legacy = true
      }
    } catch { /* ignore */ }
  }
  if (!data || !data.tabs || data.tabs.length === 0) return false
  const tabs = data.tabs
  for (const s of tabs) {
    let t: Tab | null = null
    if (s.p) {
      t = await openPath(s.p, { silent: true })
      if (t) {
        t.encoding = s.enc
        t.eol = s.eol
      }
    } else if (s.n) {
      t = newFile(s.n, s.d ?? '')
      t.encoding = s.enc
      t.eol = s.eol
      if (s.d) t.clean = null // 草稿视为未保存
    }
  }
  const idx = Math.max(0, Math.min(Number.isInteger(data.active) ? data.active : 0, store.tabs.length - 1))
  if (store.tabs[idx]) activate(store.tabs[idx].id)
  if (legacy) {
    localStorage.removeItem(LEGACY_KEY)
    void writeNow() // 迁移完成,立即写成文件
  }
  return true
}
