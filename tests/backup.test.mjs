import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { createServer } from 'vite'

const item = (id, url, title = id) => ({ id, url, title, savedAt: '2026-10-18T01:00:00.000Z' })

test('backups restore settings and hidden Read Later data while preserving wallpaper and existing entries', async () => {
  const storage = new Map()
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  }
  setActivePinia(createPinia())
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true, ws: false } })
  try {
    const { useSettingsStore } = await server.ssrLoadModule('/src/stores/settings.ts')
    const { useReadLaterStore } = await server.ssrLoadModule('/src/stores/readLater.ts')
    const { createBackup, restoreBackup } = await server.ssrLoadModule('/src/config/backup.ts')
    const settings = useSettingsStore()
    settings.setWallpaperColor('#123456')
    await settings.load()
    settings.data.widgets = []
    settings.data.notesContent = 'A note worth keeping'
    storage.set('mtab_read_later', JSON.stringify([{ ...item('same-id', 'https://saved.example/'), category: '工作' }]))
    const readLater = useReadLaterStore() // Not loaded: the widget was removed.
    const backup = createBackup(settings.exportConfig(), await readLater.exportItems())
    assert.equal(backup.schemaVersion, 1)
    assert.equal(backup.settings.wallpaperColor, '')
    assert.equal(backup.settings.wallpaperUrl, '')
    assert.deepEqual(backup.settings.wallpaperHistory, [])
    assert.equal(backup.readLater.length, 1)
    assert.equal(backup.readLater[0].category, '工作')
    assert.equal(backup.settings.notesContent, 'A note worth keeping')

    settings.data.notesContent = 'Changed locally'
    const localItem = item('same-id', 'https://local.example/')
    storage.set('mtab_read_later', JSON.stringify([localItem]))
    const result = await restoreBackup(JSON.parse(JSON.stringify(backup)), settings, readLater)
    assert.deepEqual(result, { added: 1, skipped: 0, hasReadLater: true })
    const restored = JSON.parse(storage.get('mtab_read_later'))
    assert.equal(restored.length, 2)
    assert.equal(restored[0].id, localItem.id)
    assert.notEqual(restored[1].id, localItem.id)
    assert.equal(restored[1].category, '工作')
    assert.equal(settings.data.wallpaperColor, '#123456')
    assert.equal(JSON.parse(storage.get('mtab_settings')).notesContent, 'A note worth keeping')
    assert.equal((await restoreBackup(backup, settings, readLater)).added, 0)
    assert.equal(JSON.parse(storage.get('mtab_read_later')).length, 2)

    const legacy = { exportedAt: backup.exportedAt, settings: { notesContent: 'Legacy config' } }
    const beforeLegacy = storage.get('mtab_read_later')
    assert.equal((await restoreBackup(legacy, settings, readLater)).hasReadLater, false)
    assert.equal(storage.get('mtab_read_later'), beforeLegacy)
    assert.equal(settings.data.notesContent, 'Legacy config')

    const beforeInvalid = JSON.stringify(settings.data)
    for (const invalid of [
      { ...backup, schemaVersion: 2 },
      { ...backup, readLater: [{ ...backup.readLater[0], url: 'javascript:alert(1)' }] },
      { ...backup, readLater: [{ ...backup.readLater[0], savedAt: 'invalid' }] },
      { ...backup, settings: { iconSize: -1 } },
    ]) {
      await assert.rejects(restoreBackup(invalid, settings, readLater))
      assert.equal(JSON.stringify(settings.data), beforeInvalid)
      assert.equal(storage.get('mtab_read_later'), beforeLegacy)
    }

    storage.set('mtab_read_later', '{broken json')
    await assert.rejects(readLater.exportItems()) // Never export a failed read as an empty list.
    storage.set('mtab_read_later', beforeLegacy)
    await settings.save()
  } finally {
    await server.close()
    delete globalThis.localStorage
  }
})

test('backup restoration waits for persistence and propagates save failures', async () => {
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true, ws: false } })
  try {
    const { restoreBackup } = await server.ssrLoadModule('/src/config/backup.ts')
    const { DEFAULT_SETTINGS } = await server.ssrLoadModule('/src/settings/schema.ts')
    let releaseSave
    let completed = false
    let saved = false
    const settings = {
      data: structuredClone(DEFAULT_SETTINGS),
      importConfig() { saved = true },
      save: () => new Promise((resolve) => { releaseSave = resolve }),
    }
    const queue = { importItems: async () => ({ added: 1, skipped: 0 }) }
    const restore = restoreBackup({ settings: {}, readLater: [] }, settings, queue).then(() => { completed = true })
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(saved, true)
    assert.equal(completed, false)
    releaseSave()
    await restore
    assert.equal(completed, true)
    settings.save = async () => { throw new Error('Disk full') }
    await assert.rejects(restoreBackup({ settings: {}, readLater: [] }, settings, queue), /Disk full/)
  } finally {
    await server.close()
  }
})
