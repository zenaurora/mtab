import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { createServer } from 'vite'

test('concurrent read-later additions and removals preserve every unrelated item', async () => {
  const tabs = [
    { id: 1, url: 'https://a.example/', title: 'A' },
    { id: 2, url: 'https://b.example/', title: 'B' },
    { id: 3, url: 'https://c.example/', title: 'C' },
    { id: 4, url: 'https://d.example/', title: 'D' },
  ]
  let stored = []
  let onMessage
  const changeListeners = []

  globalThis.chrome = {
    storage: {
      local: {
        get: async () => ({ mtab_read_later: structuredClone(stored) }),
        set: async ({ mtab_read_later: items }) => {
          const oldValue = stored
          stored = structuredClone(items)
          for (const listener of changeListeners) {
            listener({ mtab_read_later: { oldValue, newValue: structuredClone(stored) } }, 'local')
          }
        },
      },
      onChanged: { addListener: (listener) => changeListeners.push(listener) },
    },
    tabs: { query: async () => tabs },
    runtime: {
      onInstalled: { addListener() {} },
      onMessage: { addListener(listener) { onMessage = listener } },
      sendMessage: (message) => new Promise((resolve) => onMessage(message, {}, resolve)),
    },
    contextMenus: { onClicked: { addListener() {} } },
  }
  setActivePinia(createPinia())
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })

  try {
    await server.ssrLoadModule('/src/background.ts')
    const { useReadLaterStore } = await server.ssrLoadModule('/src/stores/readLater.ts')
    const store = useReadLaterStore()
    await store.load()

    const [first, second] = await Promise.all([
      store.captureTabs([1]),
      store.captureTabs([2]),
    ])
    assert.equal(first.ok, true)
    assert.equal(second.ok, true)
    assert.deepEqual(new Set(stored.map((item) => item.title)), new Set(['A', 'B']))

    const removed = stored.find((item) => item.title === 'A')
    assert.ok(removed)
    const [removedItem, third] = await Promise.all([
      store.changeItem({ type: 'remove', id: removed.id }),
      store.captureTabs([3]),
    ])
    assert.equal(removedItem.item?.id, removed.id)
    assert.equal(third.ok, true)
    assert.deepEqual(new Set(stored.map((item) => item.title)), new Set(['B', 'C']))

    const [restored, fourth] = await Promise.all([
      store.changeItem({ type: 'restore', item: removed }),
      store.captureTabs([4]),
    ])
    assert.equal(restored.ok, true)
    assert.equal(fourth.ok, true)
    assert.deepEqual(new Set(stored.map((item) => item.title)), new Set(['A', 'B', 'C', 'D']))

    const originalB = structuredClone(stored.find((item) => item.title === 'B'))
    const removedC = stored.find((item) => item.title === 'C')
    const [imported] = await Promise.all([
      store.importItems([
        { ...originalB, title: 'Backup B' },
        { ...originalB, title: 'E', url: 'https://e.example/' },
      ]),
      store.changeItem({ type: 'remove', id: removedC.id }),
      store.captureTabs([1]),
    ])
    assert.deepEqual(imported, { added: 1, skipped: 0 })
    assert.deepEqual(new Set(stored.map((item) => item.title)), new Set(['A', 'B', 'D', 'E']))
    assert.deepEqual(stored.find((item) => item.title === 'B'), originalB)
    assert.equal(new Set(stored.map((item) => item.id)).size, stored.length)
    assert.equal((await store.importItems(stored)).added, 0)

    const [manual, edited] = await Promise.all([
      store.changeItem({ type: 'save', draft: { title: '', url: '  reading.example/essay  ', category: '  长文 ' } }),
      store.changeItem({ type: 'save', id: originalB.id, draft: { title: '我的标题', url: originalB.url, category: '技术' } }),
      store.captureTabs([2]),
    ])
    assert.equal(manual.ok, true)
    assert.equal(manual.item.url, 'https://reading.example/essay')
    assert.equal(manual.item.title, 'reading.example')
    assert.equal(manual.item.category, '长文')
    assert.equal(edited.item.savedAt, originalB.savedAt)
    assert.equal(stored.find((item) => item.id === originalB.id).title, '我的标题')
    assert.equal(stored.find((item) => item.id === originalB.id).category, '技术')
    assert.equal(store.categories.includes('技术'), true)

    const duplicate = await store.changeItem({
      type: 'save', draft: { title: '重复', url: 'https://B.example:443', category: '' },
    })
    assert.deepEqual(duplicate, { ok: false, reason: 'duplicate' })
    assert.deepEqual(await store.changeItem({
      type: 'save', id: manual.item.id, draft: { title: '无效网址', url: 'javascript:alert(1)', category: '' },
    }), { ok: false, reason: 'invalid' })

    assert.equal((await store.captureTabs([2, 4], '专题')).ok, true)
    assert.equal(stored.find((item) => item.url === tabs[1].url).category, '专题')
    assert.equal(stored.find((item) => item.url === tabs[3].url).category, '专题')
    const removedManual = await store.changeItem({ type: 'remove', id: manual.item.id })
    assert.deepEqual(removedManual.item, manual.item)
    assert.equal(store.categories.includes('长文'), false)
    assert.equal((await store.changeItem({ type: 'restore', item: removedManual.item })).ok, true)
    assert.deepEqual(stored.find((item) => item.id === manual.item.id), manual.item)
    const moved = await store.changeItem({
      type: 'save', id: manual.item.id, draft: { title: '新标题', url: 'https://reading.example/new', category: '' },
    })
    assert.equal(moved.ok, true)
    assert.equal(moved.item.category, undefined)
    assert.equal(moved.item.url, 'https://reading.example/new')

    stored = Array.from({ length: 50 }, (_, index) => ({
      id: `full-${index}`, title: `Item ${index}`, url: `https://full.example/${index}`,
      savedAt: '2026-10-18T01:00:00.000Z',
    }))
    const fullList = structuredClone(stored)
    assert.deepEqual(await store.importItems([originalB]), { added: 0, skipped: 1 })
    assert.deepEqual(await store.changeItem({ type: 'restore', item: removedManual.item }), { ok: false, reason: 'full' })
    assert.deepEqual(await store.changeItem({
      type: 'save', draft: { title: '', url: 'https://new.example/', category: '' },
    }), { ok: false, reason: 'full' })
    assert.deepEqual(stored, fullList)
    await assert.rejects(store.importItems([{ ...originalB, url: 'file:///private/file' }]))
    assert.deepEqual(stored, fullList)

  } finally {
    await server.close()
    delete globalThis.chrome
  }
})
