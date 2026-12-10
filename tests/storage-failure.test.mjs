import assert from 'node:assert/strict'
import test from 'node:test'
import { effectScope, nextTick } from 'vue'
import { createServer } from 'vite'

test('fallback saves report failures, keep pending content, and retry the current value', async () => {
  const storage = new Map()
  let failWrites = true
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => {
      if (failWrites) throw new Error('Quota exceeded')
      storage.set(key, value)
    },
  }
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true, ws: false } })
  try {
    const { useStorage } = await server.ssrLoadModule('/src/composables/useStorage.ts')
    const state = useStorage('test', { note: '' }, (value) => value)
    await state.load()
    state.data.value.note = 'Unsaved note'
    const warn = console.warn
    console.warn = () => {}
    try {
      await assert.rejects(state.save(), /Quota exceeded/)
    } finally {
      console.warn = warn
    }
    assert.equal(state.saveStatus.value, 'error')
    assert.equal(state.data.value.note, 'Unsaved note')
    failWrites = false
    state.data.value.note += ' plus another edit'
    await state.save()
    assert.equal(state.saveStatus.value, 'idle')
    assert.equal(JSON.parse(storage.get('test')).note, 'Unsaved note plus another edit')
    await state.save()
  } finally {
    await server.close()
    delete globalThis.localStorage
  }
})

test('a slow settings write is followed by the newest queued snapshot without overlap', async () => {
  const writes = []
  let held
  let started
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => ({}),
        set: async (values) => {
          writes.push(structuredClone(values.test))
          if (!started) return
          const notify = started
          started = undefined
          await new Promise((resolve) => {
            held = resolve
            notify()
          })
        },
      },
    },
  }
  const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true, ws: false } })
  const scope = effectScope()
  try {
    const { useStorage } = await server.ssrLoadModule('/src/composables/useStorage.ts')
    const state = scope.run(() => useStorage('test', { note: '' }, (value) => value))
    await state.load()
    for (const pendingEdits of [1, 2, 5, 12]) {
      writes.length = 0
      const firstWriteStarted = new Promise((resolve) => { started = resolve })
      state.data.value.note = 'First version'
      await nextTick()
      const first = state.save()
      await firstWriteStarted

      for (let i = 1; i <= pendingEdits; i++) state.data.value.note = `Version ${i}`
      await nextTick()
      const last = state.save()
      assert.deepEqual(writes, [{ note: 'First version' }])
      held()
      await Promise.all([first, last])
      assert.deepEqual(writes, [{ note: 'First version' }, { note: `Version ${pendingEdits}` }])
    }
  } finally {
    scope.stop()
    await server.close()
    delete globalThis.chrome
  }
})
