import assert from 'node:assert/strict'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { createServer } from 'vite'

test('settings use the current canonical schema only', async () => {
  setActivePinia(createPinia())
  let readKey = ''
  let writtenSettings = ''
  let installedSettings = {
    searchBarWidth: 50,
    widgets: [],
    bookmarks: [{ id: 'old-custom', url: 'https://reading.example/', gridX: 0, gridY: 0 }],
  }
  globalThis.localStorage = {
    getItem(key) {
      readKey = key
      return JSON.stringify(installedSettings)
    },
    setItem(_key, value) {
      writtenSettings = value
    },
    removeItem() {},
  }
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })

  try {
    const { useSettingsStore } = await server.ssrLoadModule('/src/stores/settings.ts')
    const store = useSettingsStore()
    const originalWarn = console.warn
    console.warn = () => {}
    try {
      await store.load()
    } finally {
      console.warn = originalWarn
    }
    const config = store.exportConfig()

    assert.equal(readKey, 'mtab_settings')
    assert.deepEqual(JSON.parse(writtenSettings).searchBar, {
      widthPercent: 50,
      verticalPosition: 'center',
      offsetY: 0,
    })
    assert.deepEqual(JSON.parse(writtenSettings).iconArea, {
      leftPercent: 0,
      rightPercent: 0,
    })
    assert.equal('version' in config, false)
    assert.deepEqual(config.settings.searchBar, {
      widthPercent: 50,
      verticalPosition: 'center',
      offsetY: 0,
    })
    assert.equal('searchBarWidth' in config.settings, false)
    assert.equal('searchBarPosition' in config.settings, false)
    assert.equal('searchBarOffsetY' in config.settings, false)
    assert.equal('wallpaperBase64' in config.settings, false)
    assert.equal('defaultBookmarkSeedVersion' in config.settings, false)
    assert.equal(config.settings.widgets.some((widget) => widget.type === 'search'), false)
    assert.equal(config.settings.bookmarks.some(({ id }) => id === 'old-custom'), false)
    assert.equal(
      config.settings.bookmarks.some((bookmark) => 'gridW' in bookmark || 'gridH' in bookmark),
      false,
    )

    const updated = structuredClone(config)
    updated.settings.searchBar.widthPercent = 65
    updated.settings.iconArea = { leftPercent: 12, rightPercent: 18 }
    updated.settings.bookmarks[0].gridX = 1
    updated.settings.addButtonGridX = 2
    store.importConfig(updated)
    assert.equal(store.data.searchBar.widthPercent, 65)
    assert.deepEqual(store.data.iconArea, { leftPercent: 12, rightPercent: 18 })
    assert.equal(store.data.bookmarks[0].gridX, 1)
    assert.equal(store.data.addButtonGridX, 2)

    const invalid = structuredClone(updated)
    invalid.settings.bookmarks[0].gridX = -1
    assert.throws(() => store.importConfig(invalid), /greater than or equal to 0/)

    const recoveredBookmarks = config.settings.bookmarks
    console.warn = () => {}
    try {
      for (const bookmarks of [undefined, null, { url: 'https://reading.example/' }, [null]]) {
        installedSettings = { ...config.settings, bookmarks }
        setActivePinia(createPinia())
        const recovered = useSettingsStore()
        await recovered.load()
        assert.deepEqual(recovered.data.bookmarks, recoveredBookmarks)
        assert.deepEqual(JSON.parse(writtenSettings).bookmarks, recoveredBookmarks)
      }
    } finally {
      console.warn = originalWarn
    }
  } finally {
    await server.close()
  }
})

test('currency converter and read-later queue are present on a new desktop by default', async () => {
  setActivePinia(createPinia())
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem() {},
  }
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })

  try {
    const { useSettingsStore } = await server.ssrLoadModule('/src/stores/settings.ts')
    const store = useSettingsStore()
    assert.deepEqual(store.data.widgets, [
      {
        id: 'widget_read_later_default',
        type: 'read-later',
        gridX: 0,
        gridY: 3,
        gridW: 4,
        gridH: 3,
      },
      {
        id: 'widget_currency_default',
        type: 'currency',
        gridX: 0,
        gridY: 6,
        gridW: 3,
        gridH: 3,
      },
    ])
    assert.equal(store.data.readLaterWidgetIntroduced, true)
  } finally {
    await server.close()
  }
})

test('currency converter defaults, persists state, and migrates the former default', async () => {
  setActivePinia(createPinia())
  let storedValue = null
  globalThis.localStorage = {
    getItem() {
      return storedValue
    },
    setItem(_key, value) {
      storedValue = value
    },
    removeItem() {},
  }
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })

  try {
    const { useSettingsStore } = await server.ssrLoadModule('/src/stores/settings.ts')
    const firstPage = useSettingsStore()
    await firstPage.load()

    assert.deepEqual(firstPage.data.currencyConverter, {
      baseCurrency: 'USD',
      quoteCurrency: 'CNY',
      inputSide: 'base',
      inputAmount: '1',
    })

    firstPage.setCurrencyPair('EUR', 'JPY')
    firstPage.setCurrencyInput('quote', '2500')
    await firstPage.save()

    setActivePinia(createPinia())
    const nextPage = useSettingsStore()
    await nextPage.load()

    assert.deepEqual(nextPage.data.currencyConverter, {
      baseCurrency: 'EUR',
      quoteCurrency: 'JPY',
      inputSide: 'quote',
      inputAmount: '2500',
    })

    const legacySettings = nextPage.exportConfig().settings
    legacySettings.currencyConverter = {
      baseCurrency: 'CNY',
      quoteCurrency: 'USD',
    }
    storedValue = JSON.stringify(legacySettings)

    setActivePinia(createPinia())
    const migratedStore = useSettingsStore()
    await migratedStore.load()

    assert.deepEqual(migratedStore.data.currencyConverter, {
      baseCurrency: 'USD',
      quoteCurrency: 'CNY',
      inputSide: 'base',
      inputAmount: '1',
    })
    assert.deepEqual(
      JSON.parse(storedValue).currencyConverter,
      migratedStore.data.currencyConverter,
    )
  } finally {
    await server.close()
  }
})

test('valid settings from before icon-area controls are migrated and persisted', async () => {
  setActivePinia(createPinia())
  let storedValue = null
  globalThis.localStorage = {
    getItem() {
      return storedValue
    },
    setItem(_key, value) {
      storedValue = value
    },
    removeItem() {},
  }
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })

  try {
    const { useSettingsStore } = await server.ssrLoadModule('/src/stores/settings.ts')
    const seedStore = useSettingsStore()
    const legacySettings = seedStore.exportConfig().settings
    delete legacySettings.iconArea
    storedValue = JSON.stringify(legacySettings)

    setActivePinia(createPinia())
    const migratedStore = useSettingsStore()
    const originalWarn = console.warn
    console.warn = () => {}
    try {
      await migratedStore.load()
    } finally {
      console.warn = originalWarn
    }

    assert.deepEqual(migratedStore.data.iconArea, { leftPercent: 0, rightPercent: 0 })
    assert.deepEqual(JSON.parse(storedValue).iconArea, { leftPercent: 0, rightPercent: 0 })
  } finally {
    await server.close()
  }
})

test('negative legacy layout positions are migrated to the non-negative canvas', async () => {
  setActivePinia(createPinia())
  let storedValue = null
  globalThis.localStorage = {
    getItem() {
      return storedValue
    },
    setItem(_key, value) {
      storedValue = value
    },
    removeItem() {},
  }
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })

  try {
    const { useSettingsStore } = await server.ssrLoadModule('/src/stores/settings.ts')
    const seedStore = useSettingsStore()
    const legacySettings = seedStore.exportConfig().settings
    legacySettings.widgets[0].gridX = -3
    legacySettings.bookmarks[0].gridX = -2
    legacySettings.addButtonGridX = -1
    storedValue = JSON.stringify(legacySettings)

    setActivePinia(createPinia())
    const migratedStore = useSettingsStore()
    const originalWarn = console.warn
    console.warn = () => {}
    try {
      await migratedStore.load()
    } finally {
      console.warn = originalWarn
    }

    assert.equal(migratedStore.data.widgets[0].gridX, 0)
    assert.equal(migratedStore.data.bookmarks[0].gridX, 0)
    assert.equal(migratedStore.data.addButtonGridX, 0)
    assert.equal(JSON.parse(storedValue).widgets[0].gridX, 0)
    assert.equal(JSON.parse(storedValue).bookmarks[0].gridX, 0)
    assert.equal(JSON.parse(storedValue).addButtonGridX, 0)
  } finally {
    await server.close()
  }
})

test('layout store mutations preserve the non-negative coordinate invariant', async () => {
  setActivePinia(createPinia())
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem() {},
  }
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })

  try {
    const { useSettingsStore } = await server.ssrLoadModule('/src/stores/settings.ts')
    const store = useSettingsStore()
    const widget = store.data.widgets[0]
    const bookmark = store.data.bookmarks[0]

    store.moveWidget(widget.id, -4, -3)
    store.moveBookmarks([{ id: bookmark.id, gridX: -2, gridY: -1 }])
    store.moveAddButton(-5, -4)
    store.updateBookmark(bookmark.id, { gridX: -3, gridY: -2 })
    store.addBookmark({ name: 'Negative', url: 'https://example.com', gridX: -8, gridY: -7 })

    assert.deepEqual({ gridX: widget.gridX, gridY: widget.gridY }, { gridX: 0, gridY: 0 })
    assert.deepEqual({ gridX: bookmark.gridX, gridY: bookmark.gridY }, { gridX: 0, gridY: 0 })
    assert.deepEqual(
      { gridX: store.data.addButtonGridX, gridY: store.data.addButtonGridY },
      { gridX: 0, gridY: 0 },
    )
    assert.deepEqual(
      store.data.bookmarks.slice(-1).map(({ gridX, gridY }) => ({ gridX, gridY })),
      [{ gridX: 0, gridY: 0 }],
    )
  } finally {
    await server.close()
  }
})

test('legacy currency widgets are narrowed to the canonical three-cell size', async () => {
  setActivePinia(createPinia())
  let storedValue = null
  globalThis.localStorage = {
    getItem() {
      return storedValue
    },
    setItem(_key, value) {
      storedValue = value
    },
    removeItem() {},
  }
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })

  try {
    const { useSettingsStore } = await server.ssrLoadModule('/src/stores/settings.ts')
    const seedStore = useSettingsStore()
    const settings = seedStore.exportConfig().settings
    settings.widgets = [{
      id: 'widget_currency',
      type: 'currency',
      gridX: 1,
      gridY: 1,
      gridW: 4,
      gridH: 3,
    }]
    storedValue = JSON.stringify(settings)

    setActivePinia(createPinia())
    const migratedStore = useSettingsStore()
    const originalWarn = console.warn
    console.warn = () => {}
    try {
      await migratedStore.load()
    } finally {
      console.warn = originalWarn
    }

    assert.equal(migratedStore.data.widgets[0].gridW, 3)
    assert.equal(JSON.parse(storedValue).widgets[0].gridW, 3)
  } finally {
    await server.close()
  }
})
