import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

async function loadExchangeModule() {
  const server = await createServer({
    appType: 'custom',
    server: { hmr: false, middlewareMode: true, ws: false },
  })
  try {
    return await server.ssrLoadModule('/src/exchange/exchangeRate.ts')
  } finally {
    await server.close()
  }
}

test('exchange rate client requests one currency pair and validates the response', async () => {
  const exchange = await loadExchangeModule()
  let requestedUrl = ''
  const snapshot = await exchange.fetchExchangeRate('CNY', 'USD', async (url) => {
    requestedUrl = url
    return new Response(JSON.stringify({ base: 'CNY', quote: 'USD', rate: 0.1372, date: '2026-08-21' }))
  }, true)

  assert.equal(requestedUrl, 'https://api.frankfurter.dev/v2/rate/CNY/USD')
  assert.deepEqual(snapshot, {
    base: 'CNY',
    quote: 'USD',
    rate: 0.1372,
    date: '2026-08-21',
  })
})

test('amount helpers keep conversion input predictable', async () => {
  const exchange = await loadExchangeModule()
  assert.equal(exchange.parseAmount('1,234.50'), 1234.5)
  assert.equal(exchange.parseAmount('-2'), null)
  assert.equal(exchange.parseAmount(''), null)
  assert.equal(exchange.formatConvertedAmount(13.72891), '13.729')
})

test('rates survive page reloads and stale values remain available during an outage', async () => {
  const storage = new Map()
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  }
  const snapshot = { base: 'USD', quote: 'CNY', rate: 7.1, date: '2026-10-16' }
  try {
    const firstPage = await loadExchangeModule()
    await firstPage.fetchExchangeRate('USD', 'CNY', async () => new Response(JSON.stringify(snapshot)), true)
    const secondPage = await loadExchangeModule()
    assert.deepEqual(await secondPage.getCachedExchangeRate('USD', 'CNY'), snapshot)
    assert.deepEqual(await secondPage.fetchExchangeRate('USD', 'CNY', async () => {
      assert.fail('Fresh persistent cache should avoid a request')
    }), snapshot)

    const key = 'mtab_exchange_rate:USD/CNY'
    const expired = JSON.parse(storage.get(key))
    expired.expiresAt = Date.now() - 1
    storage.set(key, JSON.stringify(expired))
    const offlinePage = await loadExchangeModule()
    await assert.rejects(offlinePage.fetchExchangeRate('USD', 'CNY', async () => {
      throw new Error('Offline')
    }), /Offline/)
    assert.deepEqual(await offlinePage.getCachedExchangeRate('USD', 'CNY'), snapshot)
    await assert.rejects(offlinePage.fetchExchangeRate('USD', 'CNY', async () =>
      new Response(JSON.stringify({ ...snapshot, base: 'EUR' })), true), /invalid/)
    assert.deepEqual(await offlinePage.getCachedExchangeRate('USD', 'CNY'), snapshot)

    globalThis.localStorage.setItem = () => { throw new Error('Quota exceeded') }
    assert.deepEqual(await offlinePage.fetchExchangeRate('USD', 'CNY', async () =>
      new Response(JSON.stringify(snapshot)), true), snapshot)
  } finally {
    delete globalThis.localStorage
  }
})

test('simultaneous refreshes share a request and a timed-out request can be retried', async (t) => {
  const exchange = await loadExchangeModule()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let requests = 0
  const fetcher = async (_url, { signal }) => {
    requests++
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Timed out')), { once: true })
    })
  }
  const first = exchange.fetchExchangeRate('EUR', 'USD', fetcher, true)
  const second = exchange.fetchExchangeRate('EUR', 'USD', fetcher, true)
  const failures = Promise.all([
    assert.rejects(first, /Timed out/),
    assert.rejects(second, /Timed out/),
  ])
  t.mock.timers.tick(10_000)
  await failures
  assert.equal(requests, 1)
  const snapshot = { base: 'EUR', quote: 'USD', rate: 1.1, date: '2026-10-16' }
  assert.deepEqual(await exchange.fetchExchangeRate('EUR', 'USD', async () =>
    new Response(JSON.stringify(snapshot)), true), snapshot)
})
