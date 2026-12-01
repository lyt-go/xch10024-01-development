import { SEED_ROWS } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'field-notebook:entries'

// 浏览器里每次都从 localStorage 重新读，避免两个窗口各自缓存一份、互相看不见对方的改动。
// 没有 localStorage 的运行环境（例如单元测试）退回一份进程内数据。
let memoryFallback: Record<string, EntryRow[]> | null = null

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function hasStorage(): boolean {
  return typeof window !== 'undefined' && Boolean(window.localStorage)
}

function readStorage(): Record<string, EntryRow[]> {
  if (!hasStorage()) {
    if (memoryFallback === null) memoryFallback = clone(SEED_ROWS)
    return memoryFallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    const seeded = clone(SEED_ROWS)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded))
    return seeded
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    // 旧版本存过的数据可能缺少后来新增的模块，用示例数据补齐。
    return { ...clone(SEED_ROWS), ...parsed }
  } catch {
    const seeded = clone(SEED_ROWS)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded))
    return seeded
  }
}

function notifyChange(keys: string[]): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  window.dispatchEvent(new CustomEvent('field-notebook:changed', { detail: { keys } }))
}

export function allRows(): Record<string, EntryRow[]> {
  return readStorage()
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

// 一次写入多个模块，避免「班次记录」和「出发凭据」只落盘一半。
export function saveMany(patch: Record<string, EntryRow[]>): void {
  const base = readStorage()
  const next = { ...base, ...patch }
  if (!hasStorage()) {
    memoryFallback = next
    notifyChange(Object.keys(patch))
    return
  }
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  notifyChange(Object.keys(patch))
}

export function saveRows(key: string, rows: EntryRow[]): void {
  saveMany({ [key]: rows })
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveMany({ [key]: rows })
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}
