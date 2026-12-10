import type { ReadLaterItem } from '../types'

export const READ_LATER_STORAGE_KEY = 'mtab_read_later'
export const READ_LATER_LIMIT = 50
export const READ_LATER_CATEGORY_LIMIT = 48

export type ReadLaterDraft = { title: string; url: string; category: string }
export type ReadLaterChange =
  | { type: 'save'; id?: string; draft: ReadLaterDraft }
  | { type: 'remove'; id: string }
  | { type: 'restore'; item: ReadLaterItem }

export type ReadLaterFailure = 'invalid' | 'duplicate' | 'full' | 'missing' | 'unavailable'
export type ReadLaterChangeResult =
  | { ok: true; item: ReadLaterItem; items: ReadLaterItem[] }
  | { ok: false; reason: ReadLaterFailure }

export function normalizeReadLaterCategory(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const name = value.trim()
  return name.length <= READ_LATER_CATEGORY_LIMIT ? name : undefined
}

export function isReadableUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

export function prepareReadLaterUrl(value: string): string | undefined {
  const input = value.trim()
  if (!input) return undefined
  if (isReadableUrl(input)) return new URL(input).href
  // Allow a pasted domain without a scheme, including an optional port.
  if (!/^[^\s:/?#@]+\.[^\s:/?#@]+(?::\d+)?(?:[/?#]|$)/.test(input)) return undefined
  const candidate = `https://${input}`
  return isReadableUrl(candidate) ? new URL(candidate).href : undefined
}

export function isReadLaterItem(value: unknown): value is ReadLaterItem {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const item = value as Record<string, unknown>
  if (
    typeof item.id !== 'string' || !item.id ||
    typeof item.title !== 'string' ||
    !isReadableUrl(item.url) ||
    typeof item.savedAt !== 'string' || !Number.isFinite(Date.parse(item.savedAt)) ||
    (item.iconUrl !== undefined && typeof item.iconUrl !== 'string') ||
    (item.category !== undefined && normalizeReadLaterCategory(item.category) === undefined)
  ) return false
  return true
}

export function decodeReadLaterItems(value: unknown): ReadLaterItem[] | undefined {
  if (!Array.isArray(value) || !value.every(isReadLaterItem)) return undefined
  return value.map(({ id, title, url, savedAt, iconUrl, category }) => {
    const name = normalizeReadLaterCategory(category)
    return { id, title, url, savedAt, ...(iconUrl ? { iconUrl } : {}), ...(name ? { category: name } : {}) }
  })
}

export function decodeReadLaterChange(value: unknown): ReadLaterChange | undefined {
  if (!value || typeof value !== 'object') return undefined
  const change = value as Record<string, unknown>
  if (change.type === 'remove' && typeof change.id === 'string') return { type: 'remove', id: change.id }
  if (change.type === 'restore') {
    const item = decodeReadLaterItems([change.item])?.[0]
    return item ? { type: 'restore', item } : undefined
  }
  if (change.type !== 'save' || (change.id !== undefined && typeof change.id !== 'string')) return undefined
  if (!change.draft || typeof change.draft !== 'object') return undefined
  const { title, url, category } = change.draft as Record<string, unknown>
  if (typeof title !== 'string' || typeof url !== 'string' || typeof category !== 'string') return undefined
  return { type: 'save', id: change.id, draft: { title, url, category } }
}

export function applyReadLaterChange(items: ReadLaterItem[], change: ReadLaterChange): ReadLaterChangeResult {
  if (change.type === 'restore') {
    const { item } = change
    const existing = items.find((entry) => entry.id === item.id || new URL(entry.url).href === new URL(item.url).href)
    if (existing) return existing.id === item.id && existing.url === item.url
      ? { ok: true, item: existing, items }
      : { ok: false, reason: 'duplicate' }
    if (items.length >= READ_LATER_LIMIT) return { ok: false, reason: 'full' }
    return { ok: true, item, items: [item, ...items] }
  }

  const existing = items.find((item) => item.id === change.id)
  if (change.id !== undefined && !existing) return { ok: false, reason: 'missing' }
  if (change.type === 'remove') {
    if (!existing) return { ok: false, reason: 'missing' }
    return { ok: true, item: existing, items: items.filter((item) => item.id !== existing.id) }
  }

  const url = prepareReadLaterUrl(change.draft.url)
  const category = normalizeReadLaterCategory(change.draft.category)
  if (!url || category === undefined) return { ok: false, reason: 'invalid' }
  if (items.some((item) => item.id !== change.id && new URL(item.url).href === url)) {
    return { ok: false, reason: 'duplicate' }
  }
  if (!existing && items.length >= READ_LATER_LIMIT) return { ok: false, reason: 'full' }

  const sameUrl = existing && new URL(existing.url).href === url
  const item: ReadLaterItem = {
    id: existing?.id ?? crypto.randomUUID(),
    title: change.draft.title.trim() || new URL(url).hostname,
    url: sameUrl ? existing.url : url,
    savedAt: existing?.savedAt ?? new Date().toISOString(),
    ...(sameUrl && existing.iconUrl ? { iconUrl: existing.iconUrl } : {}),
    ...(category ? { category } : {}),
  }
  return {
    ok: true,
    item,
    items: existing ? items.map((entry) => entry.id === existing.id ? item : entry) : [item, ...items],
  }
}

/** Import fills available space without replacing entries already on this device. */
export function importReadLaterItems(incoming: ReadLaterItem[], existing: ReadLaterItem[]) {
  const items = mergeReadLaterItems([], existing)
  const urls = new Set(items.map((item) => item.url))
  const ids = new Set(items.map((item) => item.id))
  let added = 0
  let skipped = 0
  for (const item of incoming) {
    if (urls.has(item.url)) continue
    urls.add(item.url)
    if (items.length >= READ_LATER_LIMIT) {
      skipped++
      continue
    }
    const id = ids.has(item.id) ? crypto.randomUUID() : item.id
    ids.add(id)
    items.push({ ...item, id })
    added++
  }
  return { items, added, skipped }
}

export function mergeReadLaterItems(
  selected: ReadLaterItem[],
  existing: ReadLaterItem[],
): ReadLaterItem[] {
  const seen = new Set<string>()
  const merged: ReadLaterItem[] = []
  for (const item of [...selected, ...existing]) {
    if (seen.has(item.url)) continue
    seen.add(item.url)
    merged.push(item)
    if (merged.length === READ_LATER_LIMIT) break
  }
  return merged
}
