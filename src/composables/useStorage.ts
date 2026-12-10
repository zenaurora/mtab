import { ref, watch, type Ref } from 'vue'

export type SaveStatus = 'idle' | 'saving' | 'error'

const isChromeExtension =
  typeof chrome !== 'undefined' &&
  typeof chrome.storage !== 'undefined' &&
  typeof chrome.storage.local !== 'undefined'

/**
 * Reactive wrapper around chrome.storage.local.
 * Falls back to localStorage when not running as a Chrome extension.
 */
export function useStorage<T>(
  key: string,
  defaultValue: T,
  decodeValue: (value: unknown) => T | undefined,
): {
  data: Ref<T>
  saveStatus: Ref<SaveStatus>
  save: () => Promise<void>
  load: () => Promise<void>
} {
  const data = ref<T>(cloneValue(defaultValue)) as Ref<T>
  let ready = false
  const saveStatus = ref<SaveStatus>('idle')
  let savePromise: Promise<void> | null = null
  let needsSave = false
  let saveTimer: ReturnType<typeof setTimeout> | null = null

  async function load() {
    try {
      const stored = await loadStorageValue(key)
      if (stored === undefined) return
      const decoded = decodeValue(stored)
      if (decoded !== undefined) data.value = cloneValue(decoded)
      else await persistCurrentValue()
    } catch (e) {
      console.warn(`[useStorage] Failed to load key "${key}":`, e)
    } finally {
      ready = true
    }
  }

  async function persistCurrentValue() {
    // Convert Vue reactive proxies into plain JSON-compatible data before
    // handing the payload to chrome.storage.
    if (isChromeExtension) {
      await chrome.storage.local.set({ [key]: cloneValue(data.value) })
    } else {
      localStorage.setItem(key, JSON.stringify(data.value))
    }
  }

  async function flushSaveQueue() {
    while (needsSave) {
      needsSave = false
      await persistCurrentValue()
    }
  }

  function save(): Promise<void> {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    needsSave = true
    if (!savePromise) {
      saveStatus.value = 'saving'
      savePromise = Promise.resolve().then(flushSaveQueue).then(() => {
        savePromise = null
        if (needsSave) return save()
        saveStatus.value = 'idle'
      }).catch((error: unknown) => {
        savePromise = null
        needsSave = true
        saveStatus.value = 'error'
        console.warn(`[useStorage] Failed to save key "${key}":`, error)
        throw error
      })
    }
    return savePromise
  }

  // Auto-save on change with debounce
  watch(
    data,
    () => {
      if (!ready) return
      if (saveTimer) clearTimeout(saveTimer)
      saveTimer = setTimeout(() => {
        saveTimer = null
        void save().catch(() => undefined)
      }, 300)
    },
    { deep: true }
  )

  return { data, saveStatus, save, load }
}

function cloneValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export async function loadStorageValue(key: string): Promise<unknown> {
  if (isChromeExtension) {
    const result = await chrome.storage.local.get(key)
    return result[key]
  }
  const stored = localStorage.getItem(key)
  return stored === null ? undefined : JSON.parse(stored)
}
