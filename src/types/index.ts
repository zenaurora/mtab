import type { ThemeId } from '../themes'

export type { ThemeId } from '../themes'

// Search engine configuration
export interface SearchEngine {
  id: string
  name: string
  urlTemplate: string // e.g. "https://www.google.com/search?q={query}"
  icon?: string
}

// Widget types
export type WidgetType = 'clock' | 'date' | 'notes' | 'bookmarks' | 'currency' | 'read-later'

export type CurrencyCode =
  | 'CNY'
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'JPY'
  | 'HKD'
  | 'KRW'
  | 'SGD'
  | 'AUD'
  | 'CAD'
  | 'CHF'

export interface Widget {
  id: string
  type: WidgetType
  // Non-negative position from the canvas's top-left cell (not pixels)
  gridX: number   // column index (0-based)
  gridY: number   // row index (0-based)
  // Fixed size per widget type (in grid cells)
  gridW: number   // width in cells
  gridH: number   // height in cells
}

// Bookmark item
export interface Bookmark {
  id: string
  name: string
  url: string
  iconUrl?: string
  gridX: number   // non-negative column index from the canvas's left edge
  gridY: number   // row index (0-based)
}

// A short-lived reading queue. Unlike bookmarks, these entries are expected to
// leave the list once the user has finished them.
export interface ReadLaterItem {
  id: string
  title: string
  url: string
  iconUrl?: string
  savedAt: string
  category?: string
}

export interface OpenTabCandidate {
  id: number
  title: string
  url: string
  iconUrl?: string
  active: boolean
  lastAccessed: number
}

// Wallpaper history entry
export interface WallpaperEntry {
  id: string
  // Local entries point to the single Blob stored in IndexedDB.
  source: string
  sourceType: 'url' | 'local' | 'wallhaven'
  label: string  // display label
  addedAt: string // ISO date
}

// Global settings
export interface Settings {
  // Theme
  theme: ThemeId

  // Desktop icons
  iconSize: number      // 40-96 px
  iconTileColor: string // hex color, e.g. '#ffffff'
  iconTileOpacity: number // percentage 0-100
  iconLabelColor: string // empty means follow the active theme
  iconArea: {
    leftPercent: number  // horizontal inset from the left edge, 0-40%
    rightPercent: number // horizontal inset from the right edge, 0-40%
  }

  // Wallpaper
  wallpaperUrl: string
  wallpaperColor: string  // hex solid color, e.g. '#1a1a2e'
  wallpaperHistory: WallpaperEntry[]
  blurAmount: number // 0-30 px

  // Search bar
  searchBar: {
    widthPercent: number // percentage 20-80
    verticalPosition: 'top' | 'center' | 'bottom'
    offsetY: number // fine-tune vertical offset in px
  }
  activeEngineId: string
  searchEngines: SearchEngine[]

  // Theme
  darkMode: boolean
  performanceMode: boolean

  // Widgets
  widgets: Widget[]
  // Prevents the default Read Later widget from being re-added after a user
  // intentionally removes it. Missing on settings saved before the feature.
  readLaterWidgetIntroduced: boolean

  // Bookmarks
  bookmarks: Bookmark[]

  // Chrome bookmarks bar mirror
  showBrowserBookmarkBar: boolean

  // Add shortcut desktop item
  showAddButton: boolean
  addButtonGridX: number
  addButtonGridY: number

  // Notes widget content
  notesContent: string

  // Currency converter widget
  currencyConverter: {
    baseCurrency: CurrencyCode
    quoteCurrency: CurrencyCode
    inputSide: 'base' | 'quote'
    inputAmount: string
  }
}

// Export/import config structure
export interface MTabConfig {
  schemaVersion?: 1
  exportedAt: string
  settings: Settings
  readLater?: ReadLaterItem[]
}
