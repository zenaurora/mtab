import { defineStore } from 'pinia'
import { ref } from 'vue'
import { useSettingsStorage } from '../composables/useSettingsStorage'
import { loadLargeStorageValue, saveLargeStorageValue } from '../composables/useLargeStorage'
import {
  createGridSnapshot,
  findFirstFreePosition,
  type GridBounds,
  type MovableGridItem,
} from '../layout/gridLayout'
import { parseImportedConfig } from '../config/importConfig'
import { clampIconAreaInset } from '../layout/iconArea'
import type {
  Settings,
  SearchEngine,
  Widget,
  Bookmark,
  WidgetType,
  MTabConfig,
  ThemeId,
  WallpaperEntry,
  CurrencyCode,
} from '../types'
import { DEFAULT_SETTINGS, decodeStoredSettings, WIDGET_SIZES } from '../settings/schema'

const WALLPAPER_BLOB_KEY = 'mtab_wallpaper_blob'
const STORAGE_GRID: GridBounds = { minX: 0, minY: 0, maxX: 19, maxY: 29 }

let uid = 0
function genId(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${++uid}`
}

export const useSettingsStore = defineStore('settings', () => {
  let shouldPersistDecodedSettings = false
  const { data, load, save, saveStatus } = useSettingsStorage<Settings>(
    DEFAULT_SETTINGS,
    (value) => {
      const decoded = decodeStoredSettings(value)
      if (decoded?.migrated) shouldPersistDecodedSettings = true
      return decoded?.settings
    },
  )

  // Blob URL for local wallpaper. It is recreated from IndexedDB on load and
  // never persisted in the JSON settings payload.
  const wallpaperBlobUrl = ref<string>('')

  function createWallpaperBlobUrl(blob: Blob): string {
    return URL.createObjectURL(blob)
  }

  function revokeWallpaperBlobUrl() {
    if (wallpaperBlobUrl.value) {
      URL.revokeObjectURL(wallpaperBlobUrl.value)
      wallpaperBlobUrl.value = ''
    }
  }

  // ── Wallpaper ──────────────────────────────────────────
  function setWallpaperUrl(url: string) {
    revokeWallpaperBlobUrl()
    data.value.wallpaperUrl = url
    data.value.wallpaperColor = ''
  }

  function setWallpaperBlob(blob: Blob) {
    revokeWallpaperBlobUrl()
    wallpaperBlobUrl.value = createWallpaperBlobUrl(blob)
    data.value.wallpaperUrl = ''
    data.value.wallpaperColor = ''
    void saveLargeStorageValue(WALLPAPER_BLOB_KEY, blob)
  }

  function setWallpaperColor(color: string) {
    revokeWallpaperBlobUrl()
    data.value.wallpaperColor = color
    data.value.wallpaperUrl = ''
  }

  function clearWallpaper() {
    revokeWallpaperBlobUrl()
    data.value.wallpaperUrl = ''
    data.value.wallpaperColor = ''
    data.value.wallpaperHistory = data.value.wallpaperHistory.filter((entry) => entry.sourceType !== 'local')
    void saveLargeStorageValue(WALLPAPER_BLOB_KEY, '')
  }

  function setBlurAmount(amount: number) {
    data.value.blurAmount = Math.max(0, Math.min(30, amount))
  }

  // ── Wallpaper History ─────────────────────────────────
  function addToHistory(entry: Omit<WallpaperEntry, 'id' | 'addedAt'>) {
    const existing = data.value.wallpaperHistory.find((item) =>
      entry.sourceType === 'local'
        ? item.sourceType === 'local'
        : item.sourceType === entry.sourceType && item.source === entry.source,
    )
    if (existing && entry.sourceType === 'local') {
      existing.label = entry.label
      existing.addedAt = new Date().toISOString()
      return existing.id
    }
    if (existing) return existing.id
    const newEntry: WallpaperEntry = {
      ...entry,
      id: genId('wp'),
      addedAt: new Date().toISOString(),
    }
    data.value.wallpaperHistory.unshift(newEntry)
    // Keep max 30 entries
    if (data.value.wallpaperHistory.length > 30) {
      data.value.wallpaperHistory.length = 30
    }
    return newEntry.id
  }

  function removeFromHistory(id: string) {
    const idx = data.value.wallpaperHistory.findIndex((h) => h.id === id)
    if (idx !== -1) data.value.wallpaperHistory.splice(idx, 1)
  }

  function applyFromHistory(entry: WallpaperEntry) {
    if (entry.sourceType === 'local') {
      void loadStoredWallpaperBlob().then((blob) => {
        if (blob) setWallpaperBlob(blob)
      })
      return
    }
    setWallpaperUrl(entry.source)
  }

  // ── Search Bar ──────────────────────────────────────────
  function setSearchBarWidth(width: number) {
    data.value.searchBar.widthPercent = Math.max(20, Math.min(80, width))
  }

  function setSearchBarPosition(pos: Settings['searchBar']['verticalPosition']) {
    data.value.searchBar.verticalPosition = pos
  }

  function setSearchBarOffsetY(offset: number) {
    data.value.searchBar.offsetY = Math.max(-200, Math.min(200, offset))
  }

  function setActiveEngine(id: string) {
    data.value.activeEngineId = id
  }

  function addSearchEngine(engine: Omit<SearchEngine, 'id'>) {
    const newEngine: SearchEngine = { ...engine, id: genId('engine') }
    data.value.searchEngines.push(newEngine)
  }

  function removeSearchEngine(id: string) {
    const idx = data.value.searchEngines.findIndex((e) => e.id === id)
    if (idx !== -1) {
      data.value.searchEngines.splice(idx, 1)
      if (data.value.activeEngineId === id) {
        data.value.activeEngineId = data.value.searchEngines[0]?.id ?? ''
      }
    }
  }

  // ── Widgets ──────────────────────────────────────────────
  // Find a free spot on the grid (considers widgets + positioned bookmarks)
  function findFreePosition(gridW: number, gridH: number, startRow = 0): { gridX: number; gridY: number } {
    const movableItems = positionedBookmarks()
    if (data.value.showAddButton) {
      movableItems.push({
        id: '__add_btn__',
        gridX: data.value.addButtonGridX,
        gridY: data.value.addButtonGridY,
      })
    }
    const snapshot = createGridSnapshot(movableItems, data.value.widgets)
    return findFirstFreePosition(
      snapshot,
      { gridW, gridH },
      boundsForSize(gridW, gridH),
      startRow,
    )
  }

  function addWidget(type: WidgetType) {
    const size = WIDGET_SIZES[type]
    const pos = findFreePosition(size.gridW, size.gridH)
    const widget: Widget = {
      id: genId('widget'),
      type,
      gridX: pos.gridX,
      gridY: pos.gridY,
      gridW: size.gridW,
      gridH: size.gridH,
    }
    data.value.widgets.push(widget)
  }

  function removeWidget(id: string) {
    const idx = data.value.widgets.findIndex((w) => w.id === id)
    if (idx !== -1) data.value.widgets.splice(idx, 1)
  }

  function moveWidget(id: string, gridX: number, gridY: number) {
    const widget = data.value.widgets.find((w) => w.id === id)
    if (widget) {
      widget.gridX = Math.max(0, gridX)
      widget.gridY = Math.max(0, gridY)
    }
  }

  function setCurrencyPair(baseCurrency: CurrencyCode, quoteCurrency: CurrencyCode) {
    if (baseCurrency === quoteCurrency) return
    data.value.currencyConverter.baseCurrency = baseCurrency
    data.value.currencyConverter.quoteCurrency = quoteCurrency
    void save().catch(() => undefined)
  }

  function setCurrencyInput(inputSide: 'base' | 'quote', inputAmount: string) {
    data.value.currencyConverter.inputSide = inputSide
    data.value.currencyConverter.inputAmount = inputAmount
    void save().catch(() => undefined)
  }

  function moveBookmarks(patches: Array<{ id: string; gridX: number; gridY: number }>) {
    if (patches.length === 0) return
    const byId = new Map(data.value.bookmarks.map((b) => [b.id, b]))
    for (const patch of patches) {
      const bm = byId.get(patch.id)
      if (!bm) continue
      bm.gridX = Math.max(0, patch.gridX)
      bm.gridY = Math.max(0, patch.gridY)
    }
  }

  function moveAddButton(gridX: number, gridY: number) {
    data.value.addButtonGridX = Math.max(0, gridX)
    data.value.addButtonGridY = Math.max(0, gridY)
  }

  function hideAddButton() {
    data.value.showAddButton = false
  }

  function showAddButton() {
    data.value.showAddButton = true
  }

  // ── Bookmarks ──────────────────────────────────────────
  function addBookmark(
    bookmark: Omit<Bookmark, 'id' | 'gridX' | 'gridY'> & Partial<Pick<Bookmark, 'gridX' | 'gridY'>>,
  ) {
    const pos = bookmark.gridX !== undefined
      ? { gridX: Math.max(0, bookmark.gridX), gridY: Math.max(0, bookmark.gridY ?? 6) }
      : findFreePosition(1, 1, 6)
    const newBookmark: Bookmark = {
      ...bookmark,
      id: genId('bm'),
      gridX: pos.gridX,
      gridY: pos.gridY,
    }
    data.value.bookmarks.push(newBookmark)
  }

  function updateBookmark(id: string, patch: Partial<Bookmark>) {
    const bm = data.value.bookmarks.find((b) => b.id === id)
    if (!bm) return
    Object.assign(bm, patch)
    bm.gridX = Math.max(0, bm.gridX)
    bm.gridY = Math.max(0, bm.gridY)
  }

  function removeBookmark(id: string) {
    const idx = data.value.bookmarks.findIndex((b) => b.id === id)
    if (idx !== -1) data.value.bookmarks.splice(idx, 1)
  }

  // ── Notes ──────────────────────────────────────────────
  function setNotesContent(content: string) {
    data.value.notesContent = content
  }

  // ── Theme & Display ─────────────────────────────────────
  function setTheme(theme: ThemeId) {
    data.value.theme = theme
  }

  function toggleDarkMode() {
    data.value.darkMode = !data.value.darkMode
  }

  function setPerformanceMode(enabled: boolean) {
    data.value.performanceMode = enabled
  }

  function setIconSize(size: number) {
    data.value.iconSize = Math.max(40, Math.min(96, size))
  }

  function setIconAreaLeft(percent: number) {
    data.value.iconArea.leftPercent = clampIconAreaInset(percent)
  }

  function setIconAreaRight(percent: number) {
    data.value.iconArea.rightPercent = clampIconAreaInset(percent)
  }

  function setIconTileColor(color: string) {
    if (/^#[0-9a-f]{6}$/i.test(color)) data.value.iconTileColor = color.toLowerCase()
  }

  function setIconTileOpacity(opacity: number) {
    data.value.iconTileOpacity = Math.max(0, Math.min(100, opacity))
  }

  function setIconLabelColor(color: string) {
    if (color === '' || /^#[0-9a-f]{6}$/i.test(color)) {
      data.value.iconLabelColor = color.toLowerCase()
    }
  }

  // ── Export / Import ──────────────────────────────────────
  function exportConfig(): MTabConfig {
    const settings = JSON.parse(JSON.stringify(data.value)) as Settings
    settings.wallpaperUrl = ''
    settings.wallpaperColor = ''
    settings.wallpaperHistory = []
    return {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      settings,
    }
  }

  function importConfig(config: unknown) {
    const imported = parseImportedConfig(config, data.value)
    Object.assign(data.value, imported)
  }

  async function loadStoredWallpaperBlob() {
    const wallpaper = await loadLargeStorageValue<unknown>(WALLPAPER_BLOB_KEY)
    return wallpaper instanceof Blob ? wallpaper : undefined
  }

  function positionedBookmarks(): MovableGridItem[] {
    return data.value.bookmarks.map(({ id, gridX, gridY }) => ({ id, gridX, gridY }))
  }

  function boundsForSize(gridW: number, gridH: number): GridBounds {
    return {
      ...STORAGE_GRID,
      maxX: Math.max(STORAGE_GRID.minX, STORAGE_GRID.maxX - gridW + 1),
      maxY: Math.max(STORAGE_GRID.minY, STORAGE_GRID.maxY - gridH + 1),
    }
  }

  return {
    data,
    saveStatus,
    wallpaperBlobUrl,
    async load() {
      await load()
      if (shouldPersistDecodedSettings) {
        shouldPersistDecodedSettings = false
        await save()
      }
      if (!data.value.wallpaperUrl && !data.value.wallpaperColor) {
        const localWallpaper = await loadStoredWallpaperBlob()
        if (localWallpaper && !data.value.wallpaperUrl && !data.value.wallpaperColor) {
          wallpaperBlobUrl.value = createWallpaperBlobUrl(localWallpaper)
        }
      }
    },
    save,
    // wallpaper
    setWallpaperUrl,
    setWallpaperBlob,
    setWallpaperColor,
    clearWallpaper,
    setBlurAmount,
    // wallpaper history
    addToHistory,
    removeFromHistory,
    applyFromHistory,
    // search bar
    setSearchBarWidth,
    setSearchBarPosition,
    setSearchBarOffsetY,
    setActiveEngine,
    addSearchEngine,
    removeSearchEngine,
    // widgets
    addWidget,
    removeWidget,
    moveWidget,
    setCurrencyPair,
    setCurrencyInput,
    // bookmarks
    addBookmark,
    updateBookmark,
    removeBookmark,
    moveBookmarks,
    moveAddButton,
    hideAddButton,
    showAddButton,
    // notes
    setNotesContent,
    // theme & display
    setTheme,
    toggleDarkMode,
    setPerformanceMode,
    setIconSize,
    setIconAreaLeft,
    setIconAreaRight,
    setIconTileColor,
    setIconTileOpacity,
    setIconLabelColor,
    // config I/O
    exportConfig,
    importConfig,
  }
})
