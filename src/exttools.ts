import { ipc } from './ipc'
import { activeTab, store } from './state'
import { dirname, openPath } from './tabs'
import { toast } from './toast'

const KEY = 'litedit.cmds'

export interface UserCmd {
  name: string
  cmd: string
}

const DEFAULT_CMDS: UserCmd[] = [
  { name: 'Git 状态', cmd: 'git status -s' },
  { name: '目录列表', cmd: 'dir /b' },
  { name: 'Node 版本', cmd: 'node -v' },
]

export function getUserCmds(): UserCmd[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr)) return arr as UserCmd[]
    }
  } catch { /* ignore */ }
  return DEFAULT_CMDS.map((c) => ({ ...c }))
}

export function saveUserCmds(list: UserCmd[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, 12)))
  } catch { /* ignore */ }
}

/** 展开 $FILE 与 $DIR 占位符并执行命令，结果展示到底部输出面板 */
export async function runUserCommand(cmdTemplate: string, title?: string): Promise<boolean> {
  const t = activeTab()
  const file = t?.path ?? ''
  const dir = file ? dirname(file) : ''
  const cmd = cmdTemplate
    .replace(/\$FILE/g, file)
    .replace(/\$DIR/g, dir)

  const panel = document.getElementById('cmdout')!
  const info = document.getElementById('cmdout-info')!
  const outEl = document.getElementById('cmdout-pre')!
  panel.classList.remove('hidden')
  info.textContent = `正在执行: ${title || cmd} …`
  outEl.textContent = ''

  try {
    const res = await ipc.runShellCmd(cmd, dir || undefined)
    info.textContent = `${title || cmd}  [退出码: ${res.code}]`
    const combined = [res.stdout.trimEnd(), res.stderr.trimEnd() ? `[stderr]\n${res.stderr.trimEnd()}` : '']
      .filter(Boolean)
      .join('\n\n')
    outEl.textContent = combined || '(无输出)'
    return true
  } catch (e) {
    info.textContent = `执行失败: ${cmd}`
    outEl.textContent = String(e)
    toast(`命令执行失败: ${e}`)
    return false
  }
}

/** 尝试从输出行中解析 "path:line" 或 "(path:line)" 点击跳转 */
async function tryJumpFromOutputLine(lineText: string) {
  const m = /([A-Za-z]:[\\/][^\s:()"'`+]+|\.{0,2}[\\/]?[\w.\-/]+\.\w+):(\d+)/.exec(lineText)
  if (!m) return
  let p = m[1]
  const lineNo = Number(m[2])
  if (!/^[A-Za-z]:[\\/]/.test(p)) {
    const t = activeTab()
    if (t?.path) p = dirname(t.path) + '\\' + p.replace(/^\.[\\/]/, '')
  }
  const tab = await openPath(p)
  if (!tab || !store.view) return
  const l = store.view.state.doc.line(Math.max(1, Math.min(lineNo, store.view.state.doc.lines)))
  store.view.dispatch({ selection: { anchor: l.from }, scrollIntoView: true })
  store.view.focus()
}

export function initExtTools() {
  document.getElementById('cmdout-close')!.addEventListener('click', () => {
    document.getElementById('cmdout')!.classList.add('hidden')
  })
  document.getElementById('cmdout-pre')!.addEventListener('dblclick', () => {
    const sel = window.getSelection()?.toString().trim()
    if (!sel) return
    const line = sel.split('\n')[0].trim()
    void tryJumpFromOutputLine(line)
  })
}

/** 打开外部用户命令管理/运行弹窗 */
export function openExtToolsDialog() {
  const cmds = getUserCmds()
  const layer = document.getElementById('modal-layer')!
  layer.innerHTML = ''
  const mask = document.createElement('div')
  mask.className = 'modal-mask'
  const box = document.createElement('div')
  box.className = 'modal-box'
  box.style.cssText = 'min-width:500px;max-width:620px'
  box.innerHTML = `
    <div class="modal-msg" style="margin-bottom:8px">外部命令(支持 $FILE / $DIR 占位符，双击输出行号可跳转)</div>
    <div style="display:flex;gap:6px;margin-bottom:10px">
      <input id="ec-cmd" placeholder="输入要立即执行的命令，例如 git status -s 或 python &quot;$FILE&quot;" style="flex:1;font-family:var(--font-mono);font-size:12px;padding:6px 8px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);outline:none">
      <button id="ec-run-now" class="diff-btn primary">立即运行</button>
    </div>
    <div style="font-size:12px;color:var(--fg-dim);margin-bottom:4px">已保存的常用命令(最多 8 条)</div>
    <div id="ec-list" style="max-height:220px;overflow:auto;display:flex;flex-direction:column;gap:6px;margin-bottom:10px"></div>
    <div class="modal-btns">
      <button id="ec-add">+ 新增命令</button>
      <button id="ec-save" class="primary">保存并关闭</button>
    </div>`
  mask.appendChild(box)
  layer.appendChild(mask)
  layer.classList.add('visible')

  const listEl = box.querySelector('#ec-list') as HTMLDivElement
  const quickInput = box.querySelector('#ec-cmd') as HTMLInputElement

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
  mask.addEventListener('mousedown', (e) => { if (e.target === mask) close() })

  const renderList = (arr: UserCmd[]) => {
    listEl.innerHTML = ''
    arr.forEach((item, idx) => {
      const row = document.createElement('div')
      row.style.cssText = 'display:flex;gap:6px;align-items:center'
      row.innerHTML = `
        <input class="ec-name" placeholder="名称" value="${item.name.replace(/"/g, '&quot;')}" style="width:110px;padding:4px 6px;font:inherit;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);outline:none">
        <input class="ec-val" placeholder="命令内容" value="${item.cmd.replace(/"/g, '&quot;')}" style="flex:1;font-family:var(--font-mono);font-size:12px;padding:4px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);outline:none">
        <button class="diff-btn ec-go">运行</button>
        <button class="diff-btn ec-del">删</button>`
      row.querySelector('.ec-go')!.addEventListener('click', () => {
        const n = (row.querySelector('.ec-name') as HTMLInputElement).value.trim()
        const c = (row.querySelector('.ec-val') as HTMLInputElement).value.trim()
        if (!c) return
        close()
        void runUserCommand(c, n || c)
      })
      row.querySelector('.ec-del')!.addEventListener('click', () => {
        arr.splice(idx, 1)
        renderList(arr)
      })
      listEl.appendChild(row)
    })
  }

  const collect = (): UserCmd[] => {
    const out: UserCmd[] = []
    listEl.querySelectorAll(':scope > div').forEach((row) => {
      const name = (row.querySelector('.ec-name') as HTMLInputElement).value.trim()
      const cmd = (row.querySelector('.ec-val') as HTMLInputElement).value.trim()
      if (cmd) out.push({ name: name || cmd, cmd })
    })
    return out
  }

  box.querySelector('#ec-add')!.addEventListener('click', () => {
    const arr = collect()
    if (arr.length >= 8) { toast('最多保存 8 条常用命令'); return }
    arr.push({ name: `命令 ${arr.length + 1}`, cmd: '' })
    renderList(arr)
  })
  box.querySelector('#ec-save')!.addEventListener('click', () => {
    saveUserCmds(collect())
    toast('已保存外部命令')
    close()
  })
  const runQuick = () => {
    const c = quickInput.value.trim()
    if (!c) return
    close()
    void runUserCommand(c)
  }
  box.querySelector('#ec-run-now')!.addEventListener('click', runQuick)
  quickInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') runQuick() })
  renderList(cmds)
  quickInput.focus()
}
