import type { OpenTabCandidate, ReadLaterItem } from './types'
import {
  applyReadLaterChange,
  decodeReadLaterChange,
  decodeReadLaterItems,
  importReadLaterItems,
  isReadableUrl,
  mergeReadLaterItems,
  normalizeReadLaterCategory,
  READ_LATER_STORAGE_KEY,
} from './readLater/model'
import { mergeChanges } from './settings/mergeChanges'
import { SETTINGS_KEY, SETTINGS_REVISION_KEY } from './settings/storage'
import type { Settings } from './types'

const CONTEXT_MENU_ID = 'mtab-add-to-read-later'
let mutationTail: Promise<void> = Promise.resolve()

function queueMutation<T>(mutate: () => Promise<T>): Promise<T> {
  const result = mutationTail.then(mutate)
  mutationTail = result.then(() => undefined, () => undefined)
  return result
}

async function readItems(): Promise<ReadLaterItem[]> {
  const result = await chrome.storage.local.get(READ_LATER_STORAGE_KEY)
  if (result[READ_LATER_STORAGE_KEY] === undefined) return []
  const items = decodeReadLaterItems(result[READ_LATER_STORAGE_KEY])
  if (!items) throw new Error('Invalid stored Read Later list')
  return items
}

async function saveTabs(tabs: chrome.tabs.Tab[], category?: string): Promise<ReadLaterItem[]> {
  return queueMutation(async () => {
    const items = await readItems()
    const selected: ReadLaterItem[] = []
    const selectedUrls = new Set<string>()
    const savedAt = new Date().toISOString()
    for (const tab of tabs) {
      if (!isReadableUrl(tab.url)) continue
      const url = new URL(tab.url).href
      if (selectedUrls.has(url)) continue
      selectedUrls.add(url)
      const existing = items.find((item) => new URL(item.url).href === url)
      const name = category || existing?.category
      const iconUrl = tab.favIconUrl || existing?.iconUrl
      selected.push({
        id: existing?.id ?? crypto.randomUUID(),
        title: existing?.title || tab.title?.trim() || new URL(url).hostname,
        url: existing?.url ?? url,
        savedAt,
        ...(iconUrl ? { iconUrl } : {}),
        ...(name ? { category: name } : {}),
      })
    }
    if (selected.length === 0) return []
    await chrome.storage.local.set({
      [READ_LATER_STORAGE_KEY]: mergeReadLaterItems(selected, items),
    })
    return selected
  })
}

async function mergeSettings(before: Settings, after: Settings): Promise<{ settings: Settings; revision: number }> {
  return queueMutation(async () => {
    const stored = await chrome.storage.local.get([SETTINGS_KEY, SETTINGS_REVISION_KEY])
    const settings = mergeChanges(before, after, (stored[SETTINGS_KEY] ?? before) as Settings)
    const revision = (typeof stored[SETTINGS_REVISION_KEY] === 'number'
      ? stored[SETTINGS_REVISION_KEY] as number : 0) + 1
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings, [SETTINGS_REVISION_KEY]: revision })
    return { settings, revision }
  })
}

async function saveTab(tab: chrome.tabs.Tab): Promise<ReadLaterItem | undefined> {
  return (await saveTabs([tab]))[0]
}

async function showBadge(tabId: number | undefined, ok: boolean) {
  if (tabId === undefined) return
  await chrome.action.setBadgeBackgroundColor({ tabId, color: ok ? '#4f8f68' : '#b55245' })
  await chrome.action.setBadgeText({ tabId, text: ok ? '✓' : '!' })
  setTimeout(() => void chrome.action.setBadgeText({ tabId, text: '' }), 1600)
}

async function listOpenTabs(): Promise<OpenTabCandidate[]> {
  const tabs = await chrome.tabs.query({ currentWindow: true })
  return tabs
    .filter((tab) => isReadableUrl(tab.url))
    .sort((a, b) => Number(b.active) - Number(a.active) || (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))
    .flatMap((tab): OpenTabCandidate[] => tab.id === undefined || !tab.url
      ? []
      : [{
          id: tab.id,
          title: tab.title?.trim() || new URL(tab.url).hostname,
          url: tab.url,
          ...(tab.favIconUrl ? { iconUrl: tab.favIconUrl } : {}),
          active: Boolean(tab.active),
          lastAccessed: tab.lastAccessed ?? 0,
        }])
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.remove(CONTEXT_MENU_ID, () => {
    void chrome.runtime.lastError
    chrome.contextMenus.create({
      id: CONTEXT_MENU_ID,
      title: '加入续看',
      contexts: ['page', 'link'],
      documentUrlPatterns: ['http://*/*', 'https://*/*'],
      targetUrlPatterns: ['http://*/*', 'https://*/*'],
    })
  })
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID || !tab) return
  const targetUrl = info.linkUrl || info.pageUrl || tab.url
  void saveTab({
    ...tab,
    url: targetUrl,
    title: info.linkUrl ? info.selectionText || targetUrl : tab.title,
    favIconUrl: info.linkUrl ? undefined : tab.favIconUrl,
  }).then((item) => showBadge(tab.id, Boolean(item)), () => showBadge(tab.id, false))
})

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false
  const request = message as {
    type?: string
    tabIds?: unknown
    category?: unknown
    change?: unknown
    items?: unknown
    before?: unknown
    after?: unknown
  }
  if (request.type === 'read-later:change') {
    const change = decodeReadLaterChange(request.change)
    if (!change) {
      sendResponse({ ok: false, reason: 'invalid' })
      return false
    }
    void queueMutation(async () => {
      const items = await readItems()
      const result = applyReadLaterChange(items, change)
      if (!result.ok) return result
      if (result.items !== items) await chrome.storage.local.set({ [READ_LATER_STORAGE_KEY]: result.items })
      return { ok: true, item: result.item }
    }).then(sendResponse).catch(() => sendResponse({ ok: false, reason: 'unavailable' }))
    return true
  }
  if (request.type === 'read-later:import') {
    const incoming = decodeReadLaterItems(request.items)
    if (!incoming) {
      sendResponse({ ok: false, reason: 'invalid' })
      return false
    }
    void queueMutation(async () => {
      const result = importReadLaterItems(incoming, await readItems())
      if (result.added) await chrome.storage.local.set({ [READ_LATER_STORAGE_KEY]: result.items })
      return result
    }).then((result) => sendResponse({ ok: true, ...result }))
      .catch(() => sendResponse({ ok: false, reason: 'unavailable' }))
    return true
  }
  if (request.type === 'settings:merge' && isRecord(request.before) && isRecord(request.after)) {
    void mergeSettings(request.before as unknown as Settings, request.after as unknown as Settings)
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch(() => sendResponse({ ok: false, reason: 'unavailable' }))
    return true
  }
  if (request.type === 'read-later:list-tabs') {
    void listOpenTabs()
      .then((tabs) => sendResponse({ ok: true, tabs }))
      .catch(() => sendResponse({ ok: false, reason: 'unavailable' }))
    return true
  }
  if (request.type !== 'read-later:add-tabs' || !Array.isArray(request.tabIds)) return false
  const category = normalizeReadLaterCategory(request.category ?? '')
  if (category === undefined) {
    sendResponse({ ok: false, reason: 'invalid' })
    return false
  }
  const tabIds = request.tabIds.filter((id): id is number => Number.isInteger(id))
  void chrome.tabs.query({ currentWindow: true })
    .then((tabs) => saveTabs(tabs.filter((tab) => tab.id !== undefined && tabIds.includes(tab.id)), category))
    .then((items) => sendResponse(items.length
      ? { ok: true, items }
      : { ok: false, reason: 'no-page' }))
    .catch(() => sendResponse({ ok: false, reason: 'unavailable' }))
  return true
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
