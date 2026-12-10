import assert from 'node:assert/strict'
import test from 'node:test'
import { createSSRApp } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { renderToString } from '@vue/server-renderer'
import { createServer } from 'vite'

test('the read-later widget renders every saved page through the queue limit', async () => {
  const items = Array.from({ length: 50 }, (_, index) => ({
    id: `page-${index + 1}`,
    title: `Page ${index + 1}`,
    url: `https://example.com/${index + 1}`,
    savedAt: new Date(2026, 0, index + 1).toISOString(),
    ...(index === 4 ? { category: '技术长文' } : {}),
  }))
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })

  try {
    const { useReadLaterStore } = await server.ssrLoadModule('/src/stores/readLater.ts')
    const { default: ReadLaterWidget } = await server.ssrLoadModule('/src/components/widgets/ReadLaterWidget.vue')
    for (const length of [0, 1, 4, 5, 6, 16, 50]) {
      globalThis.localStorage = {
        getItem: (key) => key === 'mtab_read_later' ? JSON.stringify(items.slice(0, length)) : null,
      }
      const pinia = createPinia()
      setActivePinia(pinia)
      await useReadLaterStore().load()
      const app = createSSRApp(ReadLaterWidget)
      app.use(pinia)
      const html = await renderToString(app)
      assert.equal((html.match(/class="reading-item"/g) ?? []).length, length)
      for (let page = 1; page <= length; page++) {
        assert.ok(html.includes(`title="https://example.com/${page}"`))
        assert.ok(html.includes(`aria-label="编辑 Page ${page}"`))
        assert.ok(html.includes(`aria-label="看完并移除 Page ${page}"`))
      }
      if (length >= 5) {
        assert.match(html, /技术长文/)
        assert.match(html, /aria-label="按分类筛选"/)
      }
    }
  } finally {
    delete globalThis.localStorage
    await server.close()
  }
})
