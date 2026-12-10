import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { createServer } from 'vite'

test('two open tabs keep unrelated setting changes and save notes before navigation', async () => {
  const stored = {}
  const listeners = []
  let onMessage
  let writes = 0
  let failWrites = false
  globalThis.chrome = {
    storage: {
      local: {
        get: async (keys) => Object.fromEntries(
          (Array.isArray(keys) ? keys : [keys])
            .filter((key) => key in stored)
            .map((key) => [key, structuredClone(stored[key])]),
        ),
        set: async (values) => {
          if (failWrites) throw new Error('Disk full')
          writes++
          const changes = Object.fromEntries(Object.entries(values).map(([key, value]) => [
            key,
            { oldValue: structuredClone(stored[key]), newValue: structuredClone(value) },
          ]))
          Object.assign(stored, structuredClone(values))
          for (const listener of listeners) listener(changes, 'local')
        },
      },
      onChanged: { addListener: (listener) => listeners.push(listener) },
    },
    runtime: {
      onInstalled: { addListener() {} },
      onMessage: { addListener(listener) { onMessage = listener } },
      sendMessage: (message) => new Promise((resolve) => onMessage(message, {}, resolve)),
    },
    contextMenus: { onClicked: { addListener() {} } },
  }
  let navigatedTo = ''
  let expectedNotes = ''
  globalThis.window = { location: {
    set href(url) {
      assert.equal(stored.mtab_settings.notesContent, expectedNotes)
      navigatedTo = url
    },
  } }
  setActivePinia(createPinia())
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })

  try {
    await server.ssrLoadModule('/src/background.ts')
    const { useSettingsStorage } = await server.ssrLoadModule('/src/composables/useSettingsStorage.ts')
    const initial = { theme: 'light', notesContent: '', bookmarks: [
      { id: 'a', name: 'A' }, { id: 'b', name: 'B' },
    ] }
    const first = useSettingsStorage(initial, (value) => value)
    const second = useSettingsStorage(initial, (value) => value)
    await Promise.all([first.load(), second.load()])

    first.data.value.theme = 'dark'
    second.data.value.notesContent = 'hello'
    first.data.value.bookmarks[0].name = 'A1'
    second.data.value.bookmarks[1].name = 'B1'
    await Promise.all([first.save(), second.save()])
    assert.deepEqual(stored.mtab_settings, {
      theme: 'dark', notesContent: 'hello', bookmarks: [
        { id: 'a', name: 'A1' }, { id: 'b', name: 'B1' },
      ],
    })
    assert.equal(first.data.value.notesContent, 'hello')
    assert.equal(second.data.value.theme, 'dark')

    const noOpSave = first.save()
    await chrome.storage.local.set({
      mtab_settings: { ...structuredClone(stored.mtab_settings), notesContent: 'remote update during save' },
      mtab_settings_revision: stored.mtab_settings_revision + 1,
    })
    await noOpSave
    assert.equal(first.data.value.notesContent, 'remote update during save')

    const previousWrites = writes
    first.data.value.bookmarks[0].name = 'A2'
    first.data.value.bookmarks[1].name = 'B2'
    first.data.value.notesContent = 'one complete action'
    await first.save()
    assert.equal(writes - previousWrites, 1)
    assert.equal(first.saveStatus.value, 'idle')

    failWrites = true
    const warnBeforeFailure = console.warn
    console.warn = () => {}
    try {
      first.data.value.notesContent = 'kept after failure'
      await assert.rejects(first.save(), /Disk full/)
      assert.equal(first.saveStatus.value, 'error')
      assert.equal(first.data.value.notesContent, 'kept after failure')
    } finally {
      console.warn = warnBeforeFailure
      failWrites = false
    }
    second.data.value.theme = 'sepia'
    await Promise.all([second.save(), first.save()])
    assert.equal(stored.mtab_settings.notesContent, 'kept after failure')
    assert.equal(stored.mtab_settings.theme, 'sepia')
    assert.equal(first.saveStatus.value, 'idle')

    const { mergeChanges } = await server.ssrLoadModule('/src/settings/mergeChanges.ts')
    assert.deepEqual(
      mergeChanges(
        [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
        [{ id: 'a', name: 'A' }, { id: 'b', name: 'B2' }],
        [{ id: 'b', name: 'B' }],
      ),
      [{ id: 'b', name: 'B2' }],
    )

    const { useSettingsStore } = await server.ssrLoadModule('/src/stores/settings.ts')
    const { navigateAfterSavingSettings } = await server.ssrLoadModule('/src/utils/navigation.ts')
    const store = useSettingsStore()
    const originalWarn = console.warn
    console.warn = () => {}
    try {
      await store.load()
    } finally {
      console.warn = originalWarn
    }
    for (const content of ['typed just before click', '第 2 行\n第 3 行', '', 'A'.repeat(2048)]) {
      const destination = `https://example.com/${content.length}`
      expectedNotes = content
      store.setNotesContent(content)
      await navigateAfterSavingSettings(destination)
      assert.equal(stored.mtab_settings.notesContent, content)
      assert.equal(navigatedTo, destination)
    }
  } finally {
    await server.close()
    delete globalThis.chrome
    delete globalThis.window
  }
})

test('settings save falls back to local merge when the background response is unavailable', async () => {
  const stored = {}
  const listeners = []
  globalThis.chrome = {
    storage: {
      local: {
        get: async (keys) => Object.fromEntries(
          (Array.isArray(keys) ? keys : [keys])
            .filter((key) => key in stored)
            .map((key) => [key, structuredClone(stored[key])]),
        ),
        set: async (values) => {
          Object.assign(stored, structuredClone(values))
          const changes = Object.fromEntries(Object.entries(values).map(([key, value]) => [
            key,
            { oldValue: undefined, newValue: structuredClone(value) },
          ]))
          for (const listener of listeners) listener(changes, 'local')
        },
      },
      onChanged: { addListener: (listener) => listeners.push(listener) },
    },
    runtime: {
      sendMessage: async () => ({ ok: false, reason: 'unavailable' }),
    },
  }
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })
  try {
    const { useSettingsStorage } = await server.ssrLoadModule('/src/composables/useSettingsStorage.ts')
    const state = useSettingsStorage({ theme: 'light', gridX: 0 }, (value) => value)
    await state.load()
    state.data.value.gridX = 3
    await state.save()
    assert.equal(stored.mtab_settings.gridX, 3)
    assert.equal(stored.mtab_settings_revision, 1)
  } finally {
    await server.close()
    delete globalThis.chrome
  }
})
