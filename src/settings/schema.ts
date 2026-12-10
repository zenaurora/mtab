import type { Bookmark, SearchEngine, Settings, WidgetType } from '../types'
import { ICON_AREA_MAX_INSET_PERCENT } from '../layout/iconArea'
import { isSupportedCurrencyCode } from '../exchange/exchangeRate'

const DEFAULT_ENGINES: SearchEngine[] = [
  {
    id: 'google',
    name: 'Google',
    urlTemplate: 'https://www.google.com/search?q={query}',
  },
  {
    id: 'bing',
    name: 'Bing',
    urlTemplate: 'https://www.bing.com/search?q={query}',
  },
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    urlTemplate: 'https://duckduckgo.com/?q={query}',
  },
]

const DEFAULT_BOOKMARKS: Bookmark[] = [
  { id: 'bm_gmail', name: 'Gmail', url: 'https://mail.google.com', gridX: 4, gridY: 6 },
  { id: 'bm_bilibili', name: 'Bilibili', url: 'https://www.bilibili.com', gridX: 5, gridY: 6 },
  { id: 'bm_github', name: 'GitHub', url: 'https://github.com', gridX: 6, gridY: 6 },
  { id: 'bm_xiaohongshu', name: '小红书', url: 'https://www.xiaohongshu.com', iconUrl: 'https://www.xiaohongshu.com/favicon.ico', gridX: 7, gridY: 6 },
  { id: 'bm_douyin', name: '抖音', url: 'https://www.douyin.com', gridX: 8, gridY: 6 },
  { id: 'bm_youtube', name: 'YouTube', url: 'https://www.youtube.com', gridX: 9, gridY: 6 },
  { id: 'bm_notion', name: 'Notion', url: 'https://www.notion.so', gridX: 10, gridY: 6 },
  { id: 'bm_vercel', name: 'Vercel', url: 'https://vercel.com', gridX: 11, gridY: 6 },

  { id: 'bm_chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com', gridX: 4, gridY: 7 },
  { id: 'bm_deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com', gridX: 5, gridY: 7 },
  { id: 'bm_qwen', name: 'Qwen', url: 'https://chat.qwen.ai', gridX: 6, gridY: 7 },
  { id: 'bm_kimi', name: 'Kimi', url: 'https://kimi.com', gridX: 7, gridY: 7 },
  { id: 'bm_zai', name: 'Z.ai', url: 'https://chat.z.ai', gridX: 8, gridY: 7 },
  { id: 'bm_ai_studio', name: 'AI Studio', url: 'https://aistudio.google.com/prompts/new_chat', gridX: 9, gridY: 7 },
  { id: 'bm_ikuncode', name: 'iKunCode', url: 'https://api.ikuncode.cc', iconUrl: 'https://api.ikuncode.cc/favicon.ico', gridX: 10, gridY: 7 },
  { id: 'bm_claude', name: 'Claude', url: 'https://claude.ai', gridX: 11, gridY: 7 },
  { id: 'bm_gemini', name: 'Gemini', url: 'https://gemini.google.com', gridX: 12, gridY: 7 },
  { id: 'bm_perplexity', name: 'Perplexity', url: 'https://www.perplexity.ai', gridX: 13, gridY: 7 },
  { id: 'bm_doubao', name: '豆包', url: 'https://www.doubao.com', gridX: 14, gridY: 7 },

  { id: 'bm_figma', name: 'Figma', url: 'https://www.figma.com', gridX: 4, gridY: 8 },
  { id: 'bm_monkeytype', name: 'Monkeytype', url: 'https://monkeytype.com', gridX: 5, gridY: 8 },
  { id: 'bm_zhihu', name: '知乎', url: 'https://www.zhihu.com', gridX: 6, gridY: 8 },
  { id: 'bm_wallhaven', name: 'Wallhaven', url: 'https://wallhaven.cc', gridX: 7, gridY: 8 },
  { id: 'bm_human_benchmark', name: 'Human Benchmark', url: 'https://humanbenchmark.com', gridX: 8, gridY: 8 },
  { id: 'bm_taobao', name: '淘宝', url: 'https://www.taobao.com', gridX: 9, gridY: 8 },
  { id: 'bm_jd', name: '京东', url: 'https://www.jd.com', gridX: 10, gridY: 8 },
  { id: 'bm_google_scholar', name: 'Google Scholar', url: 'https://scholar.google.com', gridX: 11, gridY: 8 },
]

export const DEFAULT_SETTINGS: Settings = {
  theme: 'default',
  iconSize: 52,
  iconTileColor: '#ffffff',
  iconTileOpacity: 8,
  iconLabelColor: '',
  iconArea: {
    leftPercent: 0,
    rightPercent: 0,
  },
  wallpaperUrl: '',
  wallpaperColor: '',
  wallpaperHistory: [],
  blurAmount: 0,
  searchBar: {
    widthPercent: 50,
    verticalPosition: 'center',
    offsetY: 0,
  },
  activeEngineId: 'google',
  searchEngines: DEFAULT_ENGINES,
  darkMode: true,
  performanceMode: false,
  widgets: [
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
  ],
  readLaterWidgetIntroduced: true,
  bookmarks: DEFAULT_BOOKMARKS,
  showBrowserBookmarkBar: true,
  showAddButton: true,
  addButtonGridX: 15,
  addButtonGridY: 7,
  notesContent: '',
  currencyConverter: {
    baseCurrency: 'USD',
    quoteCurrency: 'CNY',
    inputSide: 'base',
    inputAmount: '1',
  },
}

export const WIDGET_SIZES: Record<WidgetType, { gridW: number; gridH: number }> = {
  clock: { gridW: 2, gridH: 2 },
  date: { gridW: 2, gridH: 1 },
  notes: { gridW: 3, gridH: 3 },
  bookmarks: { gridW: 3, gridH: 2 },
  currency: { gridW: 3, gridH: 3 },
  'read-later': { gridW: 4, gridH: 3 },
}
const WIDGET_TYPES = new Set(Object.keys(WIDGET_SIZES))

export function decodeStoredSettings(value: unknown): { settings: Settings; migrated: boolean } | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const settings = value as Record<string, unknown>
  const searchBar = settings.searchBar
  if (!searchBar || typeof searchBar !== 'object' || Array.isArray(searchBar)) return undefined
  const search = searchBar as Record<string, unknown>
  if (
    typeof search.widthPercent !== 'number' ||
    !['top', 'center', 'bottom'].includes(String(search.verticalPosition)) ||
    typeof search.offsetY !== 'number' ||
    !Array.isArray(settings.widgets) ||
    settings.widgets.some((widget) => {
      if (!widget || typeof widget !== 'object' || Array.isArray(widget)) return true
      const item = widget as Record<string, unknown>
      return (
        !WIDGET_TYPES.has(String(item.type)) ||
        !Number.isInteger(item.gridX) ||
        !Number.isInteger(item.gridY) ||
        !Number.isInteger(item.gridW) ||
        !Number.isInteger(item.gridH)
      )
    }) ||
    !Array.isArray(settings.bookmarks) ||
    settings.bookmarks.some((bookmark) => {
      if (!bookmark || typeof bookmark !== 'object') return true
      const item = bookmark as Record<string, unknown>
      return !Number.isInteger(item.gridX) || !Number.isInteger(item.gridY)
    }) ||
    !Number.isInteger(settings.addButtonGridX) ||
    !Number.isInteger(settings.addButtonGridY)
  ) {
    return undefined
  }

  // Settings saved before icon-area controls existed remain valid and receive
  // the non-restrictive default. New payloads are validated at the same seam.
  let normalized = value as Settings
  let migrated = false

  const iconArea = settings.iconArea
  if (iconArea === undefined) {
    normalized = { ...normalized, iconArea: { ...DEFAULT_SETTINGS.iconArea } }
    migrated = true
  } else {
    if (!iconArea || typeof iconArea !== 'object' || Array.isArray(iconArea)) return undefined
    const area = iconArea as Record<string, unknown>
    if (
      typeof area.leftPercent !== 'number' ||
      !Number.isFinite(area.leftPercent) ||
      area.leftPercent < 0 ||
      area.leftPercent > ICON_AREA_MAX_INSET_PERCENT ||
      typeof area.rightPercent !== 'number' ||
      !Number.isFinite(area.rightPercent) ||
      area.rightPercent < 0 ||
      area.rightPercent > ICON_AREA_MAX_INSET_PERCENT
    ) {
      return undefined
    }
  }

  const currencyConverter = settings.currencyConverter
  if (currencyConverter === undefined) {
    normalized = {
      ...normalized,
      currencyConverter: { ...DEFAULT_SETTINGS.currencyConverter },
    }
    migrated = true
  } else {
    if (!currencyConverter || typeof currencyConverter !== 'object' || Array.isArray(currencyConverter)) {
      return undefined
    }
    const converter = currencyConverter as Record<string, unknown>
    if (
      !isSupportedCurrencyCode(converter.baseCurrency) ||
      !isSupportedCurrencyCode(converter.quoteCurrency) ||
      converter.baseCurrency === converter.quoteCurrency
    ) {
      return undefined
    }

    // v1.3.0-v1.3.1 persisted only the pair. Preserve custom pairs while
    // replacing that release's exact default with the current default.
    const hasLegacyConverterShape =
      converter.inputSide === undefined && converter.inputAmount === undefined
    if (hasLegacyConverterShape) {
      const usedOldDefault = converter.baseCurrency === 'CNY' && converter.quoteCurrency === 'USD'
      normalized = {
        ...normalized,
        currencyConverter: {
          baseCurrency: usedOldDefault ? 'USD' : converter.baseCurrency,
          quoteCurrency: usedOldDefault ? 'CNY' : converter.quoteCurrency,
          inputSide: 'base',
          inputAmount: '1',
        },
      }
      migrated = true
    } else if (
      (converter.inputSide !== 'base' && converter.inputSide !== 'quote') ||
      typeof converter.inputAmount !== 'string'
    ) {
      return undefined
    }
  }

  const storedWidgets = normalized.widgets
  const hasLegacyCurrencySize = storedWidgets.some(
    (widget) => widget.type === 'currency' && (widget.gridW !== 3 || widget.gridH !== 3),
  )
  if (hasLegacyCurrencySize) {
    normalized = {
      ...normalized,
      widgets: storedWidgets.map((widget) =>
        widget.type === 'currency' ? { ...widget, gridW: 3, gridH: 3 } : widget,
      ),
    }
    migrated = true
  }

  // Introduce the queue once for existing installations. Keeping the marker
  // separate from widget presence means removing the widget remains respected.
  if (settings.readLaterWidgetIntroduced === undefined) {
    normalized = {
      ...normalized,
      readLaterWidgetIntroduced: true,
      widgets: normalized.widgets.some((widget) => widget.type === 'read-later')
        ? normalized.widgets
        : [{ ...DEFAULT_SETTINGS.widgets[0] }, ...normalized.widgets],
    }
    migrated = true
  } else if (typeof settings.readLaterWidgetIntroduced !== 'boolean') {
    return undefined
  }

  const hasNegativeLayoutPosition =
    normalized.widgets.some((widget) => widget.gridX < 0 || widget.gridY < 0) ||
    normalized.bookmarks.some((bookmark) => bookmark.gridX < 0 || bookmark.gridY < 0) ||
    normalized.addButtonGridX < 0 ||
    normalized.addButtonGridY < 0
  if (hasNegativeLayoutPosition) {
    normalized = {
      ...normalized,
      widgets: normalized.widgets.map((widget) => ({
        ...widget,
        gridX: Math.max(0, widget.gridX),
        gridY: Math.max(0, widget.gridY),
      })),
      bookmarks: normalized.bookmarks.map((bookmark) => ({
        ...bookmark,
        gridX: Math.max(0, bookmark.gridX),
        gridY: Math.max(0, bookmark.gridY),
      })),
      addButtonGridX: Math.max(0, normalized.addButtonGridX),
      addButtonGridY: Math.max(0, normalized.addButtonGridY),
    }
    migrated = true
  }

  return { settings: normalized, migrated }
}
