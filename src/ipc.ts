import { invoke } from '@tauri-apps/api/core'
import type { EncName } from './state'

export interface StatInfo {
  mtime_ms: number
  size: number
}

export interface DirEntry {
  name: string
  path: string
  is_dir: boolean
}

/** read_file 返回二进制 Response,invoke 解析为 ArrayBuffer */
export const ipc = {
  readFile: (path: string) =>
    invoke<ArrayBuffer>('read_file', { path }).then((b) => new Uint8Array(b)),
  statFile: (path: string) => invoke<StatInfo>('stat_file', { path }),
  writeText: (path: string, text: string, encoding: EncName, backup = false) =>
    invoke<[number, boolean]>('write_text', { path, text, encoding, backup }),
  readDir: (path: string) => invoke<DirEntry[]>('read_dir', { path }),
  createFile: (path: string) => invoke<void>('create_file', { path }),
  createDir: (path: string) => invoke<void>('create_dir', { path }),
  renameEntry: (from: string, to: string) => invoke<void>('rename_entry', { from, to }),
  trashDelete: (path: string) => invoke<void>('trash_delete', { path }),
  reveal: (path: string) => invoke<void>('reveal_in_explorer', { path }),
  cliFiles: () => invoke<string[]>('get_cli_files'),
  runShellCmd: (cmd: string, cwd?: string) => invoke<{ code: number; stdout: string; stderr: string }>('run_shell_cmd', { cmd, cwd }),
  appVersion: () => invoke<string>('app_version'),
  setMenuChecks: (v: {
    wrap: boolean
    whitespace: boolean
    sidebar: boolean
    preview: boolean
    toolbar: boolean
    tab_bottom: boolean
    menu_hidden: boolean
    always_on_top: boolean
    tab_locked: boolean
    backup_on_save: boolean
    auto_save_blur: boolean
    split_editor: boolean
  }) => invoke<void>('set_menu_checks', v),
  setMenuVisible: (visible: boolean) => invoke<void>('set_menu_visible', { visible }),
  setRecentFiles: (files: string[]) => invoke<void>('set_recent_files', { files }),
  setAlwaysOnTop: (on: boolean) => invoke<void>('set_always_on_top', { on }),
}
