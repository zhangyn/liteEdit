/** 应用内模态对话框(原生 dialog 不支持三按钮,自绘统一主题;串行队列防并发覆盖导致 Promise 悬挂) */

let modalQueue: Promise<unknown> = Promise.resolve()
let activeCancel: (() => void) | null = null

function showModal(msg: string, buttons: { label: string; primary?: boolean; value: string }[]): Promise<string> {
  return new Promise((resolve) => {
    const layer = document.getElementById('modal-layer')!
    layer.innerHTML = ''
    const mask = document.createElement('div')
    mask.className = 'modal-mask'
    const box = document.createElement('div')
    box.className = 'modal-box'
    const p = document.createElement('div')
    p.className = 'modal-msg'
    p.textContent = msg
    const btns = document.createElement('div')
    btns.className = 'modal-btns'

    let settled = false
    const finish = (val: string) => {
      if (settled) return
      settled = true
      document.removeEventListener('keydown', onKey, true)
      activeCancel = null
      layer.classList.remove('visible')
      layer.innerHTML = ''
      resolve(val)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        finish('cancel')
      }
    }
    activeCancel = () => finish('cancel')

    for (const b of buttons) {
      const el = document.createElement('button')
      el.textContent = b.label
      if (b.primary) el.classList.add('primary')
      el.addEventListener('click', () => finish(b.value))
      btns.appendChild(el)
    }
    box.append(p, btns)
    mask.appendChild(box)
    layer.appendChild(mask)
    layer.classList.add('visible')
    document.addEventListener('keydown', onKey, true)
    btns.querySelector<HTMLButtonElement>('button.primary')?.focus()
  })
}

function build(msg: string, buttons: { label: string; primary?: boolean; value: string }[]): Promise<string> {
  const run = () => showModal(msg, buttons)
  const next = modalQueue.then(run, run)
  modalQueue = next.catch(() => {})
  return next
}

export function closeModal() {
  activeCancel?.()
}

export function confirmModal(msg: string, okLabel = '确定'): Promise<boolean> {
  return build(msg, [
    { label: '取消', value: 'cancel' },
    { label: okLabel, primary: true, value: 'ok' },
  ]).then((v) => v === 'ok')
}

/** 保存 / 不保存 / 取消 三选一 */
export function confirm3(msg: string): Promise<'save' | 'discard' | 'cancel'> {
  return build(msg, [
    { label: '取消', value: 'cancel' },
    { label: '不保存', value: 'discard' },
    { label: '保存', primary: true, value: 'save' },
  ]).then((v) => v as 'save' | 'discard' | 'cancel')
}

/** 通用三选一(用于超大文件:尾部日志模式 / 完整打开 / 取消) */
export function choose3(
  msg: string,
  labels: { cancel: string; alt: string; ok: string },
): Promise<'cancel' | 'alt' | 'ok'> {
  return build(msg, [
    { label: labels.cancel, value: 'cancel' },
    { label: labels.alt, value: 'alt' },
    { label: labels.ok, primary: true, value: 'ok' },
  ]).then((v) => v as 'cancel' | 'alt' | 'ok')
}
