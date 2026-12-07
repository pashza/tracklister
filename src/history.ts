import type { TrackLinks } from './search'

export type HistoryEntry = {
  id: string
  createdAt: number
  label: string
  rawText: string
  results: TrackLinks[]
}

export const STORAGE_KEY = 'tracklister:history:v1'
export const MAX_HISTORY_ENTRIES = 50

function cloneResults(results: TrackLinks[]): TrackLinks[] {
  return typeof structuredClone === 'function'
    ? structuredClone(results)
    : (JSON.parse(JSON.stringify(results)) as TrackLinks[])
}

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text
  return `${text.slice(0, maxLen - 1).trimEnd()}…`
}

export function buildHistoryLabel(rawText: string, results: TrackLinks[]): string {
  if (results.length > 0) {
    const first = results[0]
    const formatted = first.displayArtist
      ? `${first.displayArtist} — ${first.displayTitle}`
      : first.displayTitle
    if (formatted.trim()) {
      return truncate(formatted.trim(), 64)
    }
  }

  const firstLine = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)
  return firstLine ? truncate(firstLine, 64) : 'Untitled search'
}

function isValidEntry(value: unknown): value is HistoryEntry {
  if (!value || typeof value !== 'object') return false
  const row = value as Partial<HistoryEntry>
  return (
    typeof row.id === 'string' &&
    typeof row.createdAt === 'number' &&
    Number.isFinite(row.createdAt) &&
    typeof row.label === 'string' &&
    typeof row.rawText === 'string' &&
    Array.isArray(row.results)
  )
}

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isValidEntry)
  } catch {
    return []
  }
}

export function saveHistory(entries: HistoryEntry[]): void {
  const copy = entries.slice(0, MAX_HISTORY_ENTRIES)
  while (copy.length > 0) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(copy))
      return
    } catch {
      copy.pop()
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY, '[]')
  } catch {
    // Ignore unavailable/full storage.
  }
}

export function addHistoryEntry(
  rawText: string,
  results: TrackLinks[],
): { entry: HistoryEntry; entries: HistoryEntry[] } {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

  const entry: HistoryEntry = {
    id,
    createdAt: Date.now(),
    label: buildHistoryLabel(rawText, results),
    rawText,
    results: cloneResults(results),
  }

  const normalizedRaw = rawText.trim()
  const existing = loadHistory().filter((item) => item.rawText.trim() !== normalizedRaw)
  const entries = [entry, ...existing].slice(0, MAX_HISTORY_ENTRIES)
  saveHistory(entries)
  return { entry, entries }
}

export function updateHistoryEntryResults(id: string, results: TrackLinks[]): HistoryEntry[] {
  const entries = loadHistory()
  const index = entries.findIndex((item) => item.id === id)
  if (index === -1) return entries

  entries[index] = {
    ...entries[index],
    results: cloneResults(results),
  }
  saveHistory(entries)
  return entries
}

export function deleteHistoryEntry(id: string): HistoryEntry[] {
  const entries = loadHistory().filter((item) => item.id !== id)
  saveHistory(entries)
  return entries
}

export function clearHistory(): void {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Ignore storage errors.
  }
}

export function formatHistoryTime(timestamp: number): string {
  const diffMs = Math.max(0, Date.now() - timestamp)
  const diffMins = Math.floor(diffMs / 60_000)
  if (diffMins < 1) return 'Just now'
  if (diffMins < 60) return `${diffMins}m ago`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `${diffHours}h ago`

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp))
}
