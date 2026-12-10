import type { CurrencyCode } from '../types'

export interface CurrencyDefinition {
  code: CurrencyCode
  symbol: string
  name: string
}

export interface ExchangeRateSnapshot {
  base: CurrencyCode
  quote: CurrencyCode
  rate: number
  date: string
}

export const SUPPORTED_CURRENCIES: CurrencyDefinition[] = [
  { code: 'CNY', symbol: '¥', name: '人民币' },
  { code: 'USD', symbol: '$', name: '美元' },
  { code: 'EUR', symbol: '€', name: '欧元' },
  { code: 'GBP', symbol: '£', name: '英镑' },
  { code: 'JPY', symbol: '¥', name: '日元' },
  { code: 'HKD', symbol: 'HK$', name: '港币' },
  { code: 'KRW', symbol: '₩', name: '韩元' },
  { code: 'SGD', symbol: 'S$', name: '新币' },
  { code: 'AUD', symbol: 'A$', name: '澳元' },
  { code: 'CAD', symbol: 'C$', name: '加元' },
  { code: 'CHF', symbol: 'Fr', name: '瑞士法郎' },
]

export const SUPPORTED_CURRENCY_CODES = new Set<CurrencyCode>(
  SUPPORTED_CURRENCIES.map((currency) => currency.code),
)

const CACHE_TTL_MS = 30 * 60 * 1000
type CachedRate = { snapshot: ExchangeRateSnapshot; expiresAt: number }
const rateCache = new Map<string, CachedRate>()
const CACHE_KEY_PREFIX = 'mtab_exchange_rate:'
const pendingRequests = new Map<string, Promise<ExchangeRateSnapshot>>()

export function isSupportedCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === 'string' && SUPPORTED_CURRENCY_CODES.has(value as CurrencyCode)
}

export function currencyDefinition(code: CurrencyCode): CurrencyDefinition {
  return SUPPORTED_CURRENCIES.find((currency) => currency.code === code) ?? SUPPORTED_CURRENCIES[0]
}

function isSnapshot(value: unknown, base: CurrencyCode, quote: CurrencyCode): value is ExchangeRateSnapshot {
  if (!value || typeof value !== 'object') return false
  const snapshot = value as Record<string, unknown>
  return snapshot.base === base && snapshot.quote === quote &&
    typeof snapshot.rate === 'number' && Number.isFinite(snapshot.rate) && snapshot.rate > 0 &&
    typeof snapshot.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(snapshot.date) &&
    Number.isFinite(Date.parse(snapshot.date))
}

async function readCachedRate(base: CurrencyCode, quote: CurrencyCode): Promise<CachedRate | undefined> {
  const pair = `${base}/${quote}`
  const memory = rateCache.get(pair)
  if (memory) return memory
  const key = CACHE_KEY_PREFIX + pair
  try {
    let value: unknown
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      value = (await chrome.storage.local.get(key))[key]
    } else if (typeof localStorage !== 'undefined') {
      const json = localStorage.getItem(key)
      if (json) value = JSON.parse(json)
    }
    if (!value || typeof value !== 'object') return undefined
    const cached = value as Record<string, unknown>
    if (!isSnapshot(cached.snapshot, base, quote) ||
      typeof cached.expiresAt !== 'number' || !Number.isFinite(cached.expiresAt) ||
      cached.expiresAt > Date.now() + CACHE_TTL_MS) return undefined
    const result = { snapshot: cached.snapshot, expiresAt: cached.expiresAt }
    rateCache.set(pair, result)
    return result
  } catch {
    return undefined
  }
}

export async function getCachedExchangeRate(base: CurrencyCode, quote: CurrencyCode) {
  return (await readCachedRate(base, quote))?.snapshot
}

async function cacheRate(snapshot: ExchangeRateSnapshot) {
  const pair = `${snapshot.base}/${snapshot.quote}`
  const value = { snapshot, expiresAt: Date.now() + CACHE_TTL_MS }
  rateCache.set(pair, value)
  const key = CACHE_KEY_PREFIX + pair
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      await chrome.storage.local.set({ [key]: value })
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(value))
    }
  } catch {
    // A cache write must not turn a successfully fetched rate into an error.
  }
}

export async function fetchExchangeRate(
  base: CurrencyCode,
  quote: CurrencyCode,
  fetcher: typeof fetch = fetch,
  force = false,
): Promise<ExchangeRateSnapshot> {
  if (base === quote) {
    return { base, quote, rate: 1, date: new Date().toISOString().slice(0, 10) }
  }

  const key = `${base}/${quote}`
  const pending = pendingRequests.get(key)
  if (pending) return pending

  const request = (async () => {
    if (!force) {
      const cached = await readCachedRate(base, quote)
      if (cached && cached.expiresAt > Date.now()) return cached.snapshot
    }
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10_000)
    try {
      const response = await fetcher(`https://api.frankfurter.dev/v2/rate/${base}/${quote}`, {
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(`Exchange rate request failed (${response.status})`)
      const payload: unknown = await response.json()
      if (!isSnapshot(payload, base, quote)) throw new Error('Exchange rate response is invalid')
      const snapshot: ExchangeRateSnapshot = {
        base: payload.base, quote: payload.quote, rate: payload.rate, date: payload.date,
      }
      await cacheRate(snapshot)
      return snapshot
    } finally {
      clearTimeout(timeout)
    }
  })().finally(() => pendingRequests.delete(key))

  pendingRequests.set(key, request)
  return request
}

export function formatConvertedAmount(value: number): string {
  if (!Number.isFinite(value)) return ''
  const digits = Math.abs(value) >= 100 ? 2 : Math.abs(value) >= 1 ? 3 : 4
  return new Intl.NumberFormat('zh-CN', {
    maximumFractionDigits: digits,
    useGrouping: false,
  }).format(value)
}

export function parseAmount(value: string): number | null {
  const normalized = value.trim().replaceAll(',', '')
  if (normalized === '') return null
  const amount = Number(normalized)
  return Number.isFinite(amount) && amount >= 0 ? amount : null
}
