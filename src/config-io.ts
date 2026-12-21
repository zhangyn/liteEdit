import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import { ipc } from './ipc'
import { saveSettings, settings, type IndentStyle, type Settings } from './state'
import { toast } from './toast'

/** 导出应用偏好设置(含外部命令)到 JSON 文件 */
export async function exportConfig(): Promise<boolean> {
  const target = await saveDialog({
    defaultPath: 'liteedit-config.json',
    title: '导出配置',
    filters: [{ name: 'JSON 配置', extensions: ['json'] }],
  })
  if (!target) return false
  let cmds: unknown = []
  try {
    const raw = localStorage.getItem('litedit.cmds')
    if (raw) cmds = JSON.parse(raw)
  } catch { /* ignore */ }
  const payload = { version: 1, settings, commands: cmds }
  await ipc.writeText(target, JSON.stringify(payload, null, 2) + '\n', 'utf-8', false)
  toast(`配置已导出: ${target}`)
  return true
}

/** 从 JSON 文件导入并立即应用偏好设置 */
export async function importConfig(applyLive: () => void): Promise<boolean> {
  const src = await openDialog({
    multiple: false,
    title: '导入配置',
    filters: [{ name: 'JSON 配置', extensions: ['json'] }],
  })
  if (typeof src !== 'string') return false
  try {
    const bytes = await ipc.readFile(src)
    const text = new TextDecoder('utf-8').decode(bytes)
    const data = JSON.parse(text) as { settings?: Partial<Settings>; commands?: unknown }
    if (!data || typeof data !== 'object' || !data.settings) {
      toast('无效的配置文件')
      return false
    }
    const s = data.settings
    const boolKeys: (keyof Settings)[] = [
      'theme', 'wrap', 'whitespace', 'sidebar', 'preview', 'toolbar',
      'tabsBottom', 'menuHidden', 'alwaysOnTop', 'backupOnSave', 'autoSaveOnBlur',
      'splitEditor', 'dupHighlight',
    ] as (keyof Settings)[]
    for (const k of boolKeys) {
      if (k in s && s[k] !== undefined) {
        ;(settings as unknown as Record<string, unknown>)[k] = s[k]
      }
    }
    if (typeof s.fontFamily === 'string') settings.fontFamily = s.fontFamily
    if (typeof s.lineHeight === 'number' && s.lineHeight >= 1 && s.lineHeight <= 3) settings.lineHeight = s.lineHeight
    if (typeof s.fontSize === 'number' && s.fontSize >= 10 && s.fontSize <= 28) settings.fontSize = s.fontSize
    if (s.indentStyle === 'tab' || s.indentStyle === '2' || s.indentStyle === '4') {
      settings.indentStyle = s.indentStyle as IndentStyle
    }
    saveSettings()
    if (Array.isArray(data.commands)) {
      localStorage.setItem('litedit.cmds', JSON.stringify(data.commands))
    }
    applyLive()
    toast('配置已导入并生效')
    return true
  } catch (e) {
    toast(`导入配置失败: ${e instanceof Error ? e.message : e}`)
    return false
  }
}
