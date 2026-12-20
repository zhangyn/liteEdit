import { toast } from './toast'

interface ShortcutRow {
  cat: string
  key: string
  desc: string
}

const ROWS: ShortcutRow[] = [
  { cat: '文件', key: 'Ctrl+N / Ctrl+O', desc: '新建 / 打开文件' },
  { cat: '文件', key: 'Ctrl+P', desc: '模糊搜索快速打开文件' },
  { cat: '文件', key: 'Ctrl+S / Ctrl+Shift+S / Ctrl+Alt+S', desc: '保存 / 另存为 / 全部保存' },
  { cat: '文件', key: 'Ctrl+Shift+P', desc: '打印 / 导出 PDF(带语法着色)' },
  { cat: '文件', key: 'Ctrl+W / Ctrl+F4', desc: '关闭当前标签' },
  { cat: '文件', key: 'Ctrl+Tab / Ctrl+Shift+Tab', desc: '切换下一个 / 上一个标签' },
  { cat: '编辑', key: 'Ctrl+Z / Ctrl+Y', desc: '撤销 / 重做' },
  { cat: '编辑', key: 'Ctrl+D / Ctrl+Shift+K', desc: '重复当前行 / 删除当前行' },
  { cat: '编辑', key: 'Ctrl+Alt+↑ / Ctrl+Alt+↓', desc: '上移行 / 下移行' },
  { cat: '编辑', key: 'Ctrl+Enter / Ctrl+Shift+Enter', desc: '下方 / 上方插入行(继承缩进)' },
  { cat: '编辑', key: 'Ctrl+C / Ctrl+X (空选区)', desc: '复制 / 剪切整行' },
  { cat: '编辑', key: 'Ctrl+Shift+U / Ctrl+U', desc: '选区或单词转大写 / 转小写' },
  { cat: '编辑', key: 'Ctrl+; / Ctrl+/', desc: '插入日期时间 / 切换注释' },
  { cat: '多光标', key: 'Ctrl+Alt+D', desc: '选中下一个相同词' },
  { cat: '多光标', key: 'Ctrl+Shift+L', desc: '一键全选所有相同词' },
  { cat: '多光标', key: 'Alt+鼠标左键拖拽', desc: '列块选择' },
  { cat: '搜索与导航', key: 'Ctrl+F / Ctrl+H / F3 / Shift+F3', desc: '查找 / 替换 / 下一个 / 上一个' },
  { cat: '搜索与导航', key: 'Ctrl+G', desc: '转到指定行' },
  { cat: '搜索与导航', key: 'Ctrl+Shift+F', desc: '在文件中查找(后缀/子目录/导出)' },
  { cat: '搜索与导航', key: 'Ctrl+Shift+← / → 或 Alt+← / →', desc: '光标位置后退 / 前进(支持跨标签)' },
  { cat: '折叠与书签', key: 'Ctrl+Shift+[ / Ctrl+Shift+]', desc: '折叠 / 展开代码块' },
  { cat: '折叠与书签', key: 'Ctrl+F2 / F2 / Shift+F2', desc: '切换书签 / 下一个 / 上一个书签' },
  { cat: '视图与窗口', key: 'Ctrl+B', desc: '显示 / 隐藏文件树与大纲侧栏' },
  { cat: '视图与窗口', key: 'Ctrl+Alt+W / Ctrl+Alt+V', desc: '切换自动换行 / Markdown·HTML 分栏预览' },
  { cat: '视图与窗口', key: 'Ctrl+Alt+P', desc: '窗口置顶开关' },
  { cat: '视图与窗口', key: 'Ctrl+Alt+R', desc: '切换当前标签只读锁定' },
  { cat: '视图与窗口', key: 'Ctrl+Alt+\\', desc: '编辑器左右分屏开关' },
  { cat: '视图与窗口', key: 'Ctrl+Alt+T', desc: '切换深浅主题' },
  { cat: '视图与窗口', key: 'Ctrl+M', desc: '显示 / 隐藏原生菜单栏' },
  { cat: '视图与窗口', key: 'Ctrl+= / Ctrl+- / Ctrl+0 / Ctrl+滚轮', desc: '字号增大 / 减小 / 重置' },
  { cat: '工具与筛选', key: 'Ctrl+1 / 2 / 3 / 4', desc: '列表合并(单/双/无引号) / 列表还原(静默)' },
  { cat: '工具与筛选', key: 'Ctrl+5 / 6 / 7 / 8', desc: 'JSON 格式化·压缩 / SQL 格式化·压缩' },
  { cat: '工具与筛选', key: 'Ctrl+Alt+L', desc: '按行筛选(日志提取)' },
  { cat: '帮助', key: 'F1', desc: '打开快捷键速查表' },
]

/** 打开可搜索快捷键速查表(F1 / 帮助菜单) */
export function openShortcutsHelp() {
  const layer = document.getElementById('modal-layer')!
  layer.innerHTML = ''
  const mask = document.createElement('div')
  mask.className = 'modal-mask'
  const box = document.createElement('div')
  box.className = 'modal-box'
  box.style.cssText = 'min-width:520px;max-width:640px'
  box.innerHTML = `
    <div class="modal-msg" style="margin-bottom:10px">快捷键速查表</div>
    <input id="kh-search" placeholder="搜索快捷键或功能名称…" style="width:100%;box-sizing:border-box;margin-bottom:10px;padding:6px 8px;font:inherit;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--fg);outline:none">
    <div id="kh-body" style="max-height:380px;overflow:auto;border:1px solid var(--border);border-radius:4px;background:var(--bg)"></div>
    <div class="modal-btns" style="margin-top:12px">
      <button id="kh-close" class="primary">关闭</button>
    </div>`
  mask.appendChild(box)
  layer.appendChild(mask)
  layer.classList.add('visible')

  const search = box.querySelector('#kh-search') as HTMLInputElement
  const body = box.querySelector('#kh-body') as HTMLDivElement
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
  box.querySelector('#kh-close')!.addEventListener('click', close)
  mask.addEventListener('mousedown', (e) => { if (e.target === mask) close() })

  const render = () => {
    const q = search.value.trim().toLowerCase()
    const filtered = q
      ? ROWS.filter((r) => r.cat.toLowerCase().includes(q) || r.key.toLowerCase().includes(q) || r.desc.toLowerCase().includes(q))
      : ROWS
    if (!filtered.length) {
      body.innerHTML = '<div style="padding:16px;text-align:center;color:var(--fg-dim)">无匹配快捷键</div>'
      return
    }
    let curCat = ''
    const html: string[] = []
    for (const r of filtered) {
      if (r.cat !== curCat) {
        curCat = r.cat
        html.push(`<div class="kh-cat">${r.cat}</div>`)
      }
      html.push(`<div class="kh-row"><span class="kh-key">${r.key}</span><span class="kh-desc">${r.desc}</span></div>`)
    }
    body.innerHTML = html.join('')
  }
  search.addEventListener('input', render)
  render()
  search.focus()
}

export { toast }
