import { ref, watch, type Ref } from 'vue'
import { mergeChanges } from '../settings/mergeChanges'
import { SETTINGS_KEY, SETTINGS_REVISION_KEY } from '../settings/storage'
import { useStorage, type SaveStatus } from './useStorage'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

/** Keeps each tab's unsaved edits while the background merges writes in storage order. */
export function useSettingsStorage<T>(defaults: T, decode: (value: unknown) => T | undefined): {
  data: Ref<T>
  saveStatus: Ref<SaveStatus>
  load: () => Promise<void>
  save: () => Promise<void>
} {
  if (typeof chrome === 'undefined' || !chrome.storage?.local || !chrome.runtime?.sendMessage) {
    return useStorage(SETTINGS_KEY, defaults, decode)
  }

  const data = ref(clone(defaults)) as Ref<T>
  const saveStatus = ref<SaveStatus>('idle')
  let baseline = clone(defaults)
  let revision = 0
  let ready = false
  let writing: Promise<void> | undefined
  let pendingRemote: { value: T; revision: number } | undefined
  let applyingStoredValue = false

  function applyStoredValue(value: T) {
    applyingStoredValue = true
    data.value = value
    applyingStoredValue = false
  }

  function applyRemote(value: T, nextRevision: number) {
    applyStoredValue(mergeChanges(baseline, clone(data.value), value))
    baseline = clone(value)
    revision = nextRevision
  }

  function applyPendingRemote() {
    const remote = pendingRemote
    pendingRemote = undefined
    if (remote && remote.revision > revision) applyRemote(remote.value, remote.revision)
  }

  function receive(value: T, nextRevision: number) {
    if (nextRevision <= revision) return
    if (writing) {
      if (!pendingRemote || nextRevision > pendingRemote.revision) {
        pendingRemote = { value: clone(value), revision: nextRevision }
      }
      return
    }
    applyRemote(value, nextRevision)
    if (!same(data.value, baseline)) void save().catch(() => undefined)
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[SETTINGS_KEY]) return
    const stored = changes[SETTINGS_KEY].newValue
    if (stored === undefined) return
    const decoded = decode(stored)
    if (!decoded) return
    const nextRevision = changes[SETTINGS_REVISION_KEY]?.newValue
    const updated = { value: decoded, revision: typeof nextRevision === 'number' ? nextRevision : revision + 1 }
    if (!ready) {
      if (!pendingRemote || updated.revision > pendingRemote.revision) pendingRemote = updated
      return
    }
    receive(updated.value, updated.revision)
  })

  async function load() {
    try {
      const stored = await chrome.storage.local.get([SETTINGS_KEY, SETTINGS_REVISION_KEY])
      if (stored[SETTINGS_KEY] !== undefined) {
        baseline = clone(stored[SETTINGS_KEY] as T)
        applyStoredValue(clone(decode(stored[SETTINGS_KEY]) ?? defaults))
      }
      revision = typeof stored[SETTINGS_REVISION_KEY] === 'number'
        ? stored[SETTINGS_REVISION_KEY] : 0
    } catch (error) {
      console.warn('[settings] Failed to load:', error)
    } finally {
      ready = true
      if (pendingRemote) {
        const remote = pendingRemote
        pendingRemote = undefined
        receive(remote.value, remote.revision)
      }
    }
  }

  async function flush() {
    while (!same(data.value, baseline)) {
      const before = clone(baseline)
      const after = clone(data.value)
      let response: { ok?: boolean; settings?: T; revision?: number }
      try {
        response = await chrome.runtime.sendMessage({ type: 'settings:merge', before, after }) as {
          ok?: boolean; settings?: T; revision?: number
        }
      } catch (error) {
        console.warn('[settings] Background merge unavailable; using direct storage:', error)
        response = await mergeLocally(before, after)
      }
      if (!response?.ok || !response.settings || typeof response.revision !== 'number') {
        try {
          response = await mergeLocally(before, after)
        } catch (error) {
          console.warn('[settings] Direct storage fallback failed:', error)
          throw error
        }
      }
      if (!response.settings || typeof response.revision !== 'number') {
        throw new Error('Settings merge failed')
      }
      try {
        const current = clone(data.value)
        baseline = clone(response.settings)
        revision = response.revision
        applyStoredValue(mergeChanges(after, current, baseline))
        applyPendingRemote()
      } catch (error) {
        console.warn('[settings] Failed to save:', error)
        throw error
      }
    }
  }

  async function mergeLocally(before: T, after: T): Promise<{ ok: true; settings: T; revision: number }> {
    const stored = await chrome.storage.local.get([SETTINGS_KEY, SETTINGS_REVISION_KEY])
    const latest = stored[SETTINGS_KEY] === undefined
      ? before
      : (decode(stored[SETTINGS_KEY]) ?? before)
    const settings = mergeChanges(before, after, latest)
    const nextRevision = (typeof stored[SETTINGS_REVISION_KEY] === 'number'
      ? stored[SETTINGS_REVISION_KEY] : 0) + 1
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings, [SETTINGS_REVISION_KEY]: nextRevision })
    return { ok: true, settings, revision: nextRevision }
  }

  function save(): Promise<void> {
    if (!ready) return Promise.resolve()
    if (!writing) {
      saveStatus.value = 'saving'
      // Capture a complete synchronous action (e.g. moving several icons) in one write.
      writing = Promise.resolve().then(flush).then(() => {
        writing = undefined
        applyPendingRemote()
        if (!same(data.value, baseline)) return save()
        saveStatus.value = 'idle'
      }).catch((error: unknown) => {
        writing = undefined
        applyPendingRemote()
        saveStatus.value = 'error'
        throw error
      })
    }
    return writing
  }

  watch(data, () => {
    if (ready && !applyingStoredValue) void save().catch(() => undefined)
  }, { deep: true, flush: 'sync' })

  return { data, saveStatus, load, save }
}
