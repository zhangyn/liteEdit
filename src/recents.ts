const KEY = 'litedit.recents'
const MAX = 15

export function getRecents(): string[] {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as string[]) : []
  } catch {
    return []
  }
}

export function saveRecents(list: string[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)))
  } catch { /* ignore */ }
}

export function addRecent(path: string) {
  const list = getRecents().filter((p) => p !== path)
  list.unshift(path)
  saveRecents(list)
}

export function removeRecent(path: string) {
  saveRecents(getRecents().filter((p) => p !== path))
}

export function clearRecents() {
  try {
    localStorage.removeItem(KEY)
  } catch { /* ignore */ }
}
