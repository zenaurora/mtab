import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { loadStorageValue } from '../composables/useStorage'
import {
  applyReadLaterChange,
  decodeReadLaterItems,
  importReadLaterItems,
  READ_LATER_STORAGE_KEY,
  type ReadLaterChange,
  type ReadLaterFailure,
} from '../readLater/model'
import type { OpenTabCandidate, ReadLaterItem } from '../types'

type ReadLaterResponse = {
  ok: boolean
  tabs?: OpenTabCandidate[]
  items?: ReadLaterItem[]
  added?: number
  skipped?: number
  reason?: 'no-page' | ReadLaterFailure
}
type ChangeResponse = { ok: true; item: ReadLaterItem } | { ok: false; reason: ReadLaterFailure }

export const useReadLaterStore = defineStore('readLater', () => {
  const data = ref<ReadLaterItem[]>([])
  const ready = ref(false)
  const loadError = ref(false)
  const inExtension = typeof chrome !== 'undefined' && Boolean(chrome.storage?.local || chrome.runtime?.sendMessage)
  let listening = false
  let storageRevision = 0
  let loading: Promise<void> | undefined
  let localMutationTail: Promise<void> = Promise.resolve()

  const items = computed(() => [...data.value].sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt)))
  const categories = computed(() => [...new Set(items.value.flatMap((item) => item.category ? [item.category] : []))]
    .sort((a, b) => a.localeCompare(b, 'zh-CN')))

  function load(): Promise<void> {
    if (loading) return loading
    if (ready.value && !loadError.value) return Promise.resolve()

    if (!listening && inExtension && chrome.storage?.onChanged) {
      listening = true
      chrome.storage.onChanged.addListener((changes, areaName) => {
        const change = changes[READ_LATER_STORAGE_KEY]
        if (areaName !== 'local' || !change) return
        storageRevision += 1
        const decoded = change.newValue === undefined ? [] : decodeReadLaterItems(change.newValue)
        loadError.value = decoded === undefined
        if (decoded) data.value = decoded
      })
    }

    const revision = storageRevision
    loading = exportItems().then((loaded) => {
      if (revision !== storageRevision) return
      data.value = loaded
      loadError.value = false
    }).catch(() => {
      if (revision === storageRevision) loadError.value = true
    }).finally(() => {
      ready.value = true
      loading = undefined
    })
    return loading
  }

  async function sendMessage<T>(message: object): Promise<T | { ok: false; reason: 'unavailable' }> {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      return { ok: false, reason: 'unavailable' }
    }
    try {
      const response = await chrome.runtime.sendMessage(message) as T | undefined
      return response ?? { ok: false, reason: 'unavailable' }
    } catch {
      return { ok: false, reason: 'unavailable' }
    }
  }

  function listOpenTabs(): Promise<ReadLaterResponse> {
    return sendMessage({ type: 'read-later:list-tabs' })
  }

  function captureTabs(tabIds: number[], category = ''): Promise<ReadLaterResponse> {
    if (tabIds.length === 0) return Promise.resolve({ ok: false, reason: 'no-page' })
    return sendMessage({ type: 'read-later:add-tabs', tabIds, category })
  }

  function queueLocalMutation<T>(mutate: () => Promise<T>): Promise<T> {
    const result = localMutationTail.then(mutate)
    localMutationTail = result.then(() => undefined, () => undefined)
    return result
  }

  function writeLocalItems(items: ReadLaterItem[]) {
    localStorage.setItem(READ_LATER_STORAGE_KEY, JSON.stringify(items))
    storageRevision += 1
    data.value = items
    loadError.value = false
  }

  async function changeItem(change: ReadLaterChange): Promise<ChangeResponse> {
    if (inExtension) return sendMessage<ChangeResponse>({ type: 'read-later:change', change })
    try {
      return await queueLocalMutation(async () => {
        const items = await exportItems()
        const result = applyReadLaterChange(items, change)
        if (!result.ok) return result
        if (result.items !== items) writeLocalItems(result.items)
        return { ok: true, item: result.item }
      })
    } catch {
      return { ok: false, reason: 'unavailable' }
    }
  }

  async function exportItems(): Promise<ReadLaterItem[]> {
    // Read storage even when the widget is hidden or has not mounted yet.
    const stored = await loadStorageValue(READ_LATER_STORAGE_KEY)
    if (stored === undefined) return []
    const decoded = decodeReadLaterItems(stored)
    if (!decoded) throw new Error('Cannot read an invalid Read Later list.')
    return decoded
  }

  async function importItems(value: unknown): Promise<{ added: number; skipped: number }> {
    const incoming = decodeReadLaterItems(value)
    if (!incoming) throw new Error('Invalid Read Later list in backup.')
    if (inExtension) {
      const response = await sendMessage<ReadLaterResponse>({ type: 'read-later:import', items: incoming })
      if (!response.ok || response.added === undefined || response.skipped === undefined) {
        throw new Error('Read Later could not be saved. Please try importing again.')
      }
      return { added: response.added, skipped: response.skipped }
    }
    return queueLocalMutation(async () => {
      const result = importReadLaterItems(incoming, await exportItems())
      if (result.added) writeLocalItems(result.items)
      return { added: result.added, skipped: result.skipped }
    })
  }

  return {
    items,
    categories,
    ready,
    loadError,
    load,
    listOpenTabs,
    captureTabs,
    changeItem,
    exportItems,
    importItems,
  }
})
