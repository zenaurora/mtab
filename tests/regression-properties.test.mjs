import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createApp, createSSRApp, h, nextTick, reactive } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { createPinia } from 'pinia'
import { createServer } from 'vite'

const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true, ws: false } })
test.after(() => server.close())
const { applyReadLaterChange, decodeReadLaterItems, importReadLaterItems, mergeReadLaterItems, READ_LATER_LIMIT } =
  await server.ssrLoadModule('/src/readLater/model.ts')
const { isSearchSubmitKey } = await server.ssrLoadModule('/src/search/searchNavigation.ts')
const { mergeChanges } = await server.ssrLoadModule('/src/settings/mergeChanges.ts')
const { fileToIconDataUrl, IconUploadError } = await server.ssrLoadModule('/src/utils/iconUpload.ts')
const { shouldRejectLoadedFavicon } = await server.ssrLoadModule('/src/utils/faviconValidation.ts')

function sequence(seed) {
  return (bound) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed / 2 ** 32 * bound)
  }
}

test('disjoint edits commute, including edits to records addressed by ID', () => {
  const random = sequence(141)
  for (let trial = 0; trial < 300; trial++) {
    const before = {
      notesContent: String(random(100)),
      iconArea: { leftPercent: random(40), rightPercent: random(40) },
      bookmarks: Array.from({ length: random(12) + 2 }, (_, i) => ({ id: String(i), name: `old-${i}`, gridX: i })),
    }
    const leftEdit = structuredClone(before)
    const rightEdit = structuredClone(before)
    const index = random(before.bookmarks.length)
    leftEdit.bookmarks[index].gridX += 1
    leftEdit.iconArea.leftPercent += 1
    rightEdit.bookmarks[index].name += '-renamed'
    rightEdit.notesContent += '-edited'

    const joined = mergeChanges(before, leftEdit, rightEdit)
    assert.deepEqual(joined, mergeChanges(before, rightEdit, leftEdit))
    assert.deepEqual(mergeChanges(before, leftEdit, joined), joined)
    assert.equal(joined.notesContent, rightEdit.notesContent)
    assert.equal(joined.iconArea.leftPercent, leftEdit.iconArea.leftPercent)
    assert.deepEqual(joined.bookmarks[index], { id: String(index), name: rightEdit.bookmarks[index].name, gridX: index + 1 })

    const deleted = structuredClone(before)
    deleted.bookmarks.splice(index, 1)
    const notesOnly = { ...before, notesContent: 'Updated' }
    assert.deepEqual(mergeChanges(before, notesOnly, deleted).bookmarks, deleted.bookmarks)
  }
})

test('settings merge has explicit counterexamples for conflicting writes and reorder-only edits', () => {
  assert.deepEqual(mergeChanges({ notes: 'old' }, { notes: 'A' }, { notes: 'B' }), { notes: 'A' })
  assert.deepEqual(mergeChanges({ notes: 'old' }, { notes: 'B' }, { notes: 'A' }), { notes: 'B' })
  const before = [{ id: 'a' }, { id: 'b' }]
  assert.deepEqual(mergeChanges(before, [...before].reverse(), before), before)
})

const page = (id, value = id) => ({
  id: String(id),
  title: `Reading ${id}`,
  url: `https://reading.example/${value}`,
  savedAt: '2026-10-18T01:00:00.000Z',
  category: 'Articles',
})

test('Read Later capture keeps one row per URL and undo round-trips saved fields', () => {
  const random = sequence(41)
  for (let trial = 0; trial < 260; trial++) {
    const existing = Array.from({ length: random(READ_LATER_LIMIT + 1) }, (_, id) => page(id))
    const selected = Array.from({ length: random(70) }, (_, id) => page(id + 100, random(85)))
    const seen = new Map()
    for (const item of [...existing].reverse().concat([...selected].reverse())) seen.set(item.url, item)
    const result = mergeReadLaterItems(selected, existing)
    assert.equal(result.length, Math.min(READ_LATER_LIMIT, seen.size))
    assert.equal(new Set(result.map((item) => item.url)).size, result.length)
    assert.ok(result.every((item) => seen.get(item.url) === item))
    assert.deepEqual(mergeReadLaterItems(selected, result), result)
    const item = result[random(result.length)]
    if (item) {
      const removed = applyReadLaterChange(result, { type: 'remove', id: item.id })
      assert.ok(removed.ok)
      const restored = applyReadLaterChange(removed.items, { type: 'restore', item: removed.item })
      assert.ok(restored.ok)
      assert.deepEqual(restored.items, [item, ...result.filter((entry) => entry.id !== item.id)])
    }

    const firstImport = importReadLaterItems(selected, existing)
    const nextImport = importReadLaterItems(selected, firstImport.items)
    assert.equal(nextImport.added, 0)
    assert.deepEqual(nextImport.items, firstImport.items)
    assert.deepEqual(firstImport.items.slice(0, existing.length), existing)
  }
})

test('legacy layout and currency pairs migrate once while preserving custom settings', async () => {
  const { decodeStoredSettings, DEFAULT_SETTINGS } = await server.ssrLoadModule('/src/settings/schema.ts')
  const { SUPPORTED_CURRENCY_CODES } = await server.ssrLoadModule('/src/exchange/exchangeRate.ts')
  for (const baseCurrency of SUPPORTED_CURRENCY_CODES) {
    for (const quoteCurrency of SUPPORTED_CURRENCY_CODES) {
      if (baseCurrency === quoteCurrency) continue
      for (const coordinate of [-104, -1, 0, 1, 29]) {
        const legacy = structuredClone(DEFAULT_SETTINGS)
        legacy.currencyConverter = { baseCurrency, quoteCurrency }
        legacy.addButtonGridX = coordinate
        legacy.addButtonGridY = 0 - coordinate
        legacy.bookmarks = [{ ...legacy.bookmarks[0], gridX: coordinate, gridY: 0 - coordinate }]
        legacy.widgets = [{ ...legacy.widgets[1], gridX: 0 - coordinate, gridY: coordinate, gridW: 4 }]
        delete legacy.iconArea
        delete legacy.readLaterWidgetIntroduced

        const migrated = decodeStoredSettings(legacy)
        assert.ok(migrated.migrated)
        const settings = migrated.settings
        assert.equal(settings.addButtonGridX, Math.max(0, coordinate))
        assert.equal(settings.addButtonGridY, Math.max(0, -coordinate))
        assert.equal(settings.bookmarks[0].url, legacy.bookmarks[0].url)
        assert.ok([...settings.widgets, ...settings.bookmarks].every(({ gridX, gridY }) => gridX >= 0 && gridY >= 0))
        assert.equal(settings.widgets.find(({ type }) => type === 'currency').gridW, 3)
        assert.equal(settings.widgets.filter(({ type }) => type === 'read-later').length, 1)
        const oldDefault = baseCurrency === 'CNY' && quoteCurrency === 'USD'
        assert.deepEqual(settings.currencyConverter, {
          baseCurrency: oldDefault ? 'USD' : baseCurrency,
          quoteCurrency: oldDefault ? 'CNY' : quoteCurrency,
          inputSide: 'base',
          inputAmount: '1',
        })

        for (const inputSide of ['base', 'quote']) {
          const canonical = { ...settings, currencyConverter: { ...settings.currencyConverter, inputSide, inputAmount: '001.20' } }
          assert.deepEqual(decodeStoredSettings(canonical), { settings: canonical, migrated: false })
        }
      }
    }
  }
})

test('shape validation alone does not guarantee uniqueness or the Read Later storage limit', () => {
  const duplicate = [page(1), page(1, 'another-url')]
  assert.deepEqual(decodeReadLaterItems(duplicate), duplicate)
  assert.equal(mergeReadLaterItems(duplicate, []).length, 2)
  const oversized = Array.from({ length: READ_LATER_LIMIT + 1 }, (_, index) => page(index))
  assert.deepEqual(decodeReadLaterItems(oversized), oversized)
  assert.equal(mergeReadLaterItems(oversized, []).length, READ_LATER_LIMIT)
})

test('only a non-composing Enter requests search submission', () => {
  for (const key of ['Enter', 'Escape', 'a', '汉', 'Tab', 'Process', 'Unidentified']) {
    assert.equal(isSearchSubmitKey({ key, isComposing: true }), false)
    assert.equal(isSearchSubmitKey({ key, isComposing: false }), key === 'Enter')
  }
})

test('icon upload rejects unsupported formats and oversized files before reading or decoding', async () => {
  const stop = () => assert.fail('Unsupported or oversized input reached file I/O')
  for (const [name, type, limit] of [
    ['icon.svg', 'image/svg+xml', 512 * 1024],
    ['icon.png', 'image/png', 10 * 1024 * 1024],
    ['icon.jpeg', 'image/jpeg', 10 * 1024 * 1024],
    ['icon.webp', 'image/webp', 10 * 1024 * 1024],
  ]) {
    for (const offset of [1, 256, limit]) {
      for (const mime of ['', type]) {
        await assert.rejects(fileToIconDataUrl({ name, type: mime, size: limit + offset, text: stop }), IconUploadError)
      }
    }
  }
  for (const size of [0, 1, 512, 10 * 1024 * 1024 + 1]) {
    for (const type of ['', 'image/gif']) {
      await assert.rejects(fileToIconDataUrl({ name: 'icon.GIF', type, size, text: stop }), IconUploadError)
    }
  }
})

test('SVG upload rejects parser failures and strips disallowed DOM content before serialization', async () => {
  const removed = new Set()
  let parsed
  globalThis.DOMParser = class {
    parseFromString(input, type) {
      assert.equal(type, 'image/svg+xml')
      const element = {
        nodeName: input === 'wrong root' ? 'html' : 'svg',
        attributes: [{ name: 'onload', value: '' }, { name: 'viewBox', value: '0 0 8 8' }],
        removeAttribute(name) { this.attributes = this.attributes.filter((attribute) => attribute.name !== name) },
      }
      parsed = {
        documentElement: element,
        querySelector(query) { return query === 'parsererror' && input === 'parser failure' },
        querySelectorAll(query) {
          if (query === '*') return [element]
          assert.equal(query, 'script, foreignObject')
          return ['script', 'foreignObject'].map((name) => ({ remove: () => removed.add(name) }))
        },
      }
      return parsed
    }
  }
  let clean = ''
  globalThis.XMLSerializer = class {
    serializeToString(root) {
      assert.equal(root, parsed.documentElement)
      assert.deepEqual(root.attributes.map(({ name }) => name), ['viewBox'])
      assert.deepEqual(removed, new Set(['script', 'foreignObject']))
      return clean
    }
  }

  try {
    const upload = (text) => fileToIconDataUrl(new File([text], 'icon.svg', { type: 'image/svg+xml' }))
    for (const invalid of ['wrong root', 'parser failure']) await assert.rejects(upload(invalid), IconUploadError)
    for (const label of ['bookmark', '续看', '読書']) {
      clean = `<svg><title>${label}</title></svg>`
      const url = await upload('valid SVG')
      assert.equal(Buffer.from(url.split(',')[1], 'base64').toString('utf8'), clean)
    }
    clean = 'x'.repeat(64 * 1024 + 1)
    await assert.rejects(upload('valid SVG'), /64KB/)
  } finally {
    delete globalThis.DOMParser
    delete globalThis.XMLSerializer
  }
})

test('bookmark editing keeps partial data URLs in the text field and previews uploaded image URLs', async () => {
  const { default: Editor } = await server.ssrLoadModule('/src/components/BookmarkEditorModal.vue')
  for (const [iconUrl, preview] of [
    ['', false],
    ['data:', false],
    ['data:image/png', false],
    ['data:text/plain;base64,AAAA', false],
    ['https://reading.example/favicon.ico', false],
    ['data:image/png;base64,AAAA', true],
    ['data:image/svg+xml;base64,PHN2Zy8+', true],
  ]) {
    const bookmark = { id: 'site', name: 'Site', url: 'https://reading.example/', iconUrl }
    const app = createSSRApp({ render: () => h(Editor, { bookmark }) })
    app.use(createPinia())
    const context = {}
    await renderToString(app, context)
    assert.equal(context.teleports.body.includes('class="icon-upload-preview"'), preview)
  }
})

test('favicon filtering keeps uploads and rejects blank or undersized automatic images', () => {
  let pixel
  let sample
  const originalDocument = globalThis.document
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas')
      sample = {
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: (_, x, y, width, height) => {
            assert.equal(x, 0)
            assert.equal(y, 0)
            assert.ok(width >= 1 && height >= 1 && width <= 64 && height <= 64)
          },
          getImageData: () => ({ data: new Uint8ClampedArray(sample.width * sample.height * 4).map((_, i) => pixel[i % 4]) }),
        }),
      }
      return sample
    },
  }
  try {
    for (const dimension of [1, 7, 8, 24, 128, 4096]) {
      const image = { currentSrc: 'https://reading.example/favicon.ico', naturalWidth: dimension, naturalHeight: dimension }
      for (const [rgba, blank] of [
        [[255, 255, 255, 255], true],
        [[0, 0, 0, 0], true],
        [[70, 100, 25, 255], false],
        [[0, 0, 0, 255], false],
      ]) {
        sample = undefined
        pixel = rgba
        assert.equal(shouldRejectLoadedFavicon(image), blank || dimension < 8)
        if (sample) assert.deepEqual([sample.width, sample.height], [0, 0])
        sample = undefined
        assert.equal(shouldRejectLoadedFavicon({ ...image, currentSrc: 'data:image/png;base64,AAAA' }), false)
        assert.equal(sample, undefined)
      }
    }
  } finally {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

test('favicon candidate transitions exhaust in order and reset on bookmark changes', async () => {
  const { default: FaviconImage } = await server.ssrLoadModule('/src/components/FaviconImage.vue')
  const app = createApp({})
  app.provide(Symbol.for('v-scx'), { modules: new Set() })
  const props = reactive({ bookmark: { url: '' } })
  const icon = app.runWithContext(() => FaviconImage.setup(props, { expose() {} }))

  for (const [url, iconUrl, candidates] of [
    ['https://alpha.example/b', undefined, ['https://alpha.example/favicon.ico', 'https://www.google.com/s2/favicons?domain=alpha.example&sz=128']],
    ['https://beta.example/', 'https://beta.example/favicon.ico', ['https://beta.example/favicon.ico', 'https://www.google.com/s2/favicons?domain=beta.example&sz=128']],
    ['invalid', 'data:image/png;base64,AAAA', ['data:image/png;base64,AAAA']],
    ['invalid', undefined, []],
  ]) {
    props.bookmark = { url, iconUrl }
    await nextTick()
    for (const expected of candidates) {
      assert.equal(icon.iconSrc.value, expected)
      icon.nextCandidate()
    }
    for (let i = 0; i < 3; i++) {
      assert.equal(icon.iconSrc.value, '')
      icon.nextCandidate()
    }
  }
})

function luminance(hex) {
  const linear = hex.match(/../g).map((pair) => {
    const channel = Number.parseInt(pair, 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
}

test('currency option text has explicit contrast in every shipped palette', async () => {
  const [theme, widget] = await Promise.all([
    readFile(new URL('../src/styles/global.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/widgets/CurrencyWidget.vue', import.meta.url), 'utf8'),
  ])
  assert.match(widget, /\.currency-widget\s*\{[^}]*color-scheme:\s*dark/)
  assert.match(widget, /:global\(\.light\) \.currency-widget\s*\{[^}]*color-scheme:\s*light/)
  const [, options] = /select option\s*\{([^}]+)\}/.exec(widget)
  assert.match(options, /color:\s*var\(--text-primary\)/)
  assert.match(options, /background-color:\s*var\(--wallpaper-background\)/)

  const palettes = [...theme.matchAll(/([^{}]+)\{\s*--wallpaper-background:\s*#([a-f\d]{6});([^}]+)\}/gi)]
  assert.ok(palettes.length >= 10)
  for (const [, selector, background, body] of palettes) {
    const [, text] = /--text-primary:\s*#([a-f\d]{6});/i.exec(body)
    const pair = [luminance(background), luminance(text)].sort((a, b) => b - a)
    assert.ok((pair[0] + 0.05) / (pair[1] + 0.05) >= 4.5, selector.trim())
  }
})
