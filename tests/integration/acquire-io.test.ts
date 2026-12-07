import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createReplaySource } from '@/acquire/replay-source'
import { createSerpApiSource, type SerpApiSourceOptions } from '@/acquire/serpapi-source'
import { contentHashOf, createSnapshotStore, SnapshotIntegrityError, SnapshotPathError } from '@/acquire/snapshot-store'
import { SourceError } from '@/acquire/source'
import { createRetailerRepository } from '@/db/repositories/retailers'
import { seedDatabase } from '@/db/seed'
import { createLogger } from '@/lib/logger'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const KEY = 'k3y-that-must-never-leak'
const REQUEST = { url: 'serpapi:home_depot?nao=0&ps=24&q=batteries&store_id=6891' }
const OK_BODY = JSON.stringify({ search_metadata: { status: 'Success' }, products: [] })
const never = new AbortController().signal

type Call = Readonly<{ url: URL; init: RequestInit | undefined }>

describe('data API client', () => {
  let calls: Call[]
  let lines: string[]
  let waits: number[]
  const answers = (...responses: (Response | Error)[]) => {
    const queue = [...responses]
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: new URL(String(input)), init })
      const next = queue.length > 1 ? queue.shift() : queue[0]
      if (next instanceof Error) throw next
      return (next as Response).clone()
    }) as typeof fetch
  }
  const json = (status: number, body: unknown) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  const source = (fetchImpl: typeof fetch, overrides: Partial<SerpApiSourceOptions> = {}) =>
    createSerpApiSource({
      apiKey: KEY,
      allowedHosts: ['serpapi.com'],
      timeoutMs: 1_000,
      maxResponseBytes: 10_000,
      transientRetries: 2,
      retryDelayMs: 100,
      log: createLogger((line) => lines.push(line), () => 0),
      fetchImpl,
      sleep: async (ms) => void waits.push(ms),
      ...overrides,
    })
  const failure = async (promise: Promise<unknown>) => {
    try {
      await promise
    } catch (error) {
      return error instanceof SourceError ? { code: error.code, message: error.message, httpStatus: error.httpStatus } : error
    }
    return 'no error'
  }

  beforeEach(() => {
    calls = []
    lines = []
    waits = []
  })

  it('calls the provider with the engine, the stored parameters and the key, and follows no redirect', async () => {
    const response = await source(answers(json(200, OK_BODY))).fetch(REQUEST, never)
    expect(response).toEqual({ body: OK_BODY, httpStatus: 200 })
    const [{ url, init }] = calls
    expect(`${url.origin}${url.pathname}`).toBe('https://serpapi.com/search.json')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      engine: 'home_depot',
      q: 'batteries',
      nao: '0',
      ps: '24',
      store_id: '6891',
      api_key: KEY,
    })
    expect(init?.redirect).toBe('error')
  })

  it('removes the key from the body it returns', async () => {
    const echo = JSON.stringify({ search_metadata: { status: 'Success', url: `https://x.test/?api_key=${KEY}`, note: KEY } })
    const { body } = await source(answers(json(200, echo))).fetch(REQUEST, never)
    expect(body).not.toContain(KEY)
    expect(body).toContain('[redacted]')
  })

  it('refuses to call when the provider is not on the retailer allowlist, without any request', async () => {
    const blocked = source(answers(json(200, OK_BODY)), { allowedHosts: ['example.test'] })
    expect(await failure(blocked.fetch(REQUEST, never))).toMatchObject({ code: 'host_not_allowed' })
    expect(await failure(blocked.fetchAllowance(never))).toMatchObject({ code: 'host_not_allowed' })
    expect(calls).toHaveLength(0)
  })

  it.each([
    [401, { error: 'Invalid API key.' }, 'auth'],
    [403, { error: 'Forbidden' }, 'auth'],
    [429, { error: 'Your account has run out of searches.' }, 'quota'],
    [429, { error: 'Hourly throughput limit exceeded.' }, 'rate_limited'],
    [400, { error: 'Missing query `q` parameter.' }, 'provider_error'],
  ])('classifies HTTP %i %j as %s and does not retry', async (status, body, code) => {
    expect(await failure(source(answers(json(status, body))).fetch(REQUEST, never))).toMatchObject({ code, httpStatus: status })
    expect(calls).toHaveLength(1)
  })

  it('treats an error inside a 200 response, or an unfinished search, as a provider error', async () => {
    const withError = source(answers(json(200, { error: `Bad thing for key ${KEY}` })))
    const result = await failure(withError.fetch(REQUEST, never))
    expect(result).toMatchObject({ code: 'provider_error' })
    expect(JSON.stringify(result)).not.toContain(KEY)
    const unfinished = source(answers(json(200, { search_metadata: { status: 'Processing' } })))
    expect(await failure(unfinished.fetch(REQUEST, never))).toMatchObject({ code: 'provider_error' })
  })

  it('retries a server error and a dropped connection with growing waits, then succeeds', async () => {
    const flaky = source(answers(json(503, 'busy'), new TypeError(`fetch failed for ?api_key=${KEY}`), json(200, OK_BODY)))
    expect((await flaky.fetch(REQUEST, never)).httpStatus).toBe(200)
    expect(calls).toHaveLength(3)
    expect(waits).toEqual([100, 200])
    expect(lines.join('')).not.toContain(KEY)
  })

  it('gives up after the allowed retries with a transient error that names no URL', async () => {
    const down = source(answers(new TypeError(`fetch failed for https://serpapi.com/search.json?api_key=${KEY}`)))
    const result = await failure(down.fetch(REQUEST, never))
    expect(result).toMatchObject({ code: 'transient' })
    expect(JSON.stringify(result)).not.toContain(KEY)
    expect(calls).toHaveLength(3)
  })

  it('retries when the connection drops while the body is being read', async () => {
    let attempts = 0
    const dropping = (async () => {
      attempts += 1
      if (attempts < 3) {
        return new Response(new ReadableStream({ start: (controller) => controller.error(new TypeError('terminated')) }))
      }
      return new Response(OK_BODY)
    }) as typeof fetch
    expect((await source(dropping).fetch(REQUEST, never)).body).toBe(OK_BODY)
    expect(attempts).toBe(3)
    const alwaysDropping = (async () =>
      new Response(new ReadableStream({ start: (controller) => controller.error(new TypeError('terminated')) }))) as typeof fetch
    expect(await failure(source(alwaysDropping).fetch(REQUEST, never))).toMatchObject({ code: 'transient' })
  })

  it('refuses a response larger than the limit, whether or not its size was declared', async () => {
    const huge = JSON.stringify({ search_metadata: { status: 'Success' }, padding: 'x'.repeat(20_000) })
    expect(await failure(source(answers(json(200, huge))).fetch(REQUEST, never))).toMatchObject({ code: 'provider_error', message: 'The response is too large' })
    const declared = new Response('{}', { status: 200, headers: { 'content-length': '999999' } })
    expect(await failure(source(answers(declared)).fetch(REQUEST, never))).toMatchObject({ code: 'provider_error' })
    expect(calls).toHaveLength(2)
  })

  it('classifies a refusal by its status even when its body cannot be read, and does not retry it', async () => {
    const dropped = (status: number) =>
      (async () => {
        calls.push({ url: new URL('https://serpapi.com/search'), init: undefined })
        return new Response(new ReadableStream({ start: (controller) => controller.error(new TypeError('terminated')) }), { status })
      }) as typeof fetch
    expect(await failure(source(dropped(429)).fetch(REQUEST, never))).toMatchObject({ code: 'rate_limited', httpStatus: 429 })
    expect(await failure(source(dropped(401)).fetch(REQUEST, never))).toMatchObject({ code: 'auth', httpStatus: 401 })
    expect(calls).toHaveLength(2)
    const oversized = json(403, JSON.stringify({ error: 'x'.repeat(20_000) }))
    expect(await failure(source(answers(oversized)).fetch(REQUEST, never))).toMatchObject({ code: 'auth', httpStatus: 403 })
  })

  it('measures the size limit in bytes, not characters', async () => {
    const body = JSON.stringify({ search_metadata: { status: 'Success' }, note: '\u00e9'.repeat(6_000) })
    expect(body.length).toBeLessThan(10_000)
    expect(await failure(source(answers(json(200, body))).fetch(REQUEST, never))).toMatchObject({ message: 'The response is too large' })
  })

  it('hands on a search that matched nothing, since that is how a page past the end comes back', async () => {
    const body = JSON.stringify({ search_metadata: { status: 'Success' }, error: "Home Depot hasn't returned any results for this query." })
    expect(await source(answers(json(200, body))).fetch(REQUEST, never)).toEqual({ body, httpStatus: 200 })
    const broken = JSON.stringify({ search_metadata: { status: 'Success' }, error: 'Search failed' })
    expect(await failure(source(answers(json(200, broken))).fetch(REQUEST, never))).toMatchObject({ code: 'provider_error', httpStatus: 200 })
  })

  it('stops at once when the job is aborted, without retrying', async () => {
    const controller = new AbortController()
    const aborting = (async () => {
      calls.push({ url: new URL('https://serpapi.com/'), init: undefined })
      controller.abort(new Error('stop'))
      throw new DOMException('aborted', 'AbortError')
    }) as typeof fetch
    await expect(source(aborting).fetch(REQUEST, controller.signal)).rejects.toThrow('stop')
    expect(calls).toHaveLength(1)
  })

  it('reads what the account has left and nothing else from the account response', async () => {
    const account = { api_key: KEY, account_email: 'someone@example.test', total_searches_left: 244, this_hour_searches: 6, account_rate_limit_per_hour: 50 }
    const allowance = await source(answers(json(200, account))).fetchAllowance(never)
    expect(allowance).toEqual({ searchesLeft: 244, hourlyLeft: 44 })
    expect(`${calls[0].url.origin}${calls[0].url.pathname}`).toBe('https://serpapi.com/account.json')
    const partial = await source(answers(json(200, { total_searches_left: 3 }))).fetchAllowance(never)
    expect(partial).toEqual({ searchesLeft: 3, hourlyLeft: null })
    expect(await failure(source(answers(json(200, { plan: 'free' }))).fetchAllowance(never))).toMatchObject({ code: 'provider_error' })
    // A cut-off body must not put any of its text (the account email) into the error.
    const cutOff = await failure(source(answers(json(200, '{"account_email":"someone@example.test","total_sear'))).fetchAllowance(never))
    expect(cutOff).toMatchObject({ code: 'provider_error', message: 'The account response was not understood' })
    expect(JSON.stringify(cutOff)).not.toContain('someone')
  })
})

describe('replay source', () => {
  it('answers from saved responses, records what was asked, and fails for anything else', async () => {
    const replay = createReplaySource((request, timesAsked) => (request.url === 'a' ? `answer ${timesAsked}` : undefined))
    expect(await replay.fetch({ url: 'a' }, never)).toEqual({ body: 'answer 1', httpStatus: 200 })
    expect((await replay.fetch({ url: 'a' }, never)).body).toBe('answer 2')
    await expect(replay.fetch({ url: 'b' }, never)).rejects.toMatchObject({ code: 'not_found' })
    expect(replay.requests()).toEqual(['a', 'a', 'b'])
    const failing = createReplaySource(() => new SourceError('quota', 'out'))
    await expect(failing.fetch({ url: 'a' }, never)).rejects.toMatchObject({ code: 'quota' })
    await expect(replay.fetch({ url: 'a' }, AbortSignal.abort(new Error('stopped')))).rejects.toThrow('stopped')
  })
})

describe('snapshot store', () => {
  let database: TestDatabase
  let rawDirectory: string
  const capture = (body: string, overrides: Record<string, unknown> = {}) => {
    const retailer = createRetailerRepository(database.db).findAll().find((entry) => entry.slug === 'homedepot')
    return {
      retailerId: retailer?.id ?? 0,
      retailerSlug: 'homedepot',
      kind: 'listing' as const,
      url: REQUEST.url,
      body,
      storeIdSeen: '6891',
      capturedAt: FIXED_NOW,
      captureMode: 'api' as const,
      ...overrides,
    }
  }

  beforeEach(() => {
    database = createTestDatabase()
    seedDatabase(database.db, FIXED_NOW)
    rawDirectory = mkdtempSync(path.join(tmpdir(), 'pricing-agent-raw-'))
  })

  afterEach(() => {
    database.destroy()
    rmSync(rawDirectory, { recursive: true, force: true })
  })

  it('writes the response under the retailer and month, named by its hash, and indexes it', () => {
    const store = createSnapshotStore(rawDirectory)
    const snapshot = store.save(database.db, capture('{"a":1}'))
    expect(snapshot).toMatchObject({ kind: 'listing', url: REQUEST.url, byteSize: 7, storeIdSeen: '6891', captureMode: 'api' })
    expect(snapshot.contentHash).toMatch(/^[0-9a-f]{64}$/)
    expect(snapshot.path).toBe(`homedepot/${new Date(FIXED_NOW).toISOString().slice(0, 7)}/listing-${snapshot.contentHash}.json`)
    expect(existsSync(path.join(rawDirectory, snapshot.path))).toBe(true)
    expect(store.read(snapshot)).toBe('{"a":1}')
    expect(readdirSync(path.dirname(path.join(rawDirectory, snapshot.path)))).toHaveLength(1)
  })

  it('stores the same response to the same request once, and a different one separately', () => {
    const store = createSnapshotStore(rawDirectory)
    const first = store.save(database.db, capture('{"a":1}'))
    const again = store.save(database.db, capture('{"a":1}', { capturedAt: FIXED_NOW + 5 }))
    const changed = store.save(database.db, capture('{"a":2}', { capturedAt: FIXED_NOW + 5 }))
    expect(again.id).toBe(first.id)
    expect(again.capturedAt).toBe(FIXED_NOW)
    expect(changed.id).not.toBe(first.id)
  })

  it('removes credentials before hashing, so the archive never holds one', () => {
    const store = createSnapshotStore(rawDirectory)
    const snapshot = store.save(database.db, capture(`{"link":"https://x.test/?api_key=${KEY}&q=1"}`))
    expect(store.read(snapshot)).toBe('{"link":"https://x.test/?api_key=[redacted]&q=1"}')
  })

  it('keeps a hand-entered sheet as it was saved, apart from a configured credential', () => {
    vi.stubEnv('SERPAPI_KEY', KEY)
    try {
      const store = createSnapshotStore(rawDirectory)
      const text = `title,link\nBattery token=5,https://www.lowes.com/pd/1?key=abc\nPasted ${KEY} by mistake,x\n`
      const snapshot = store.save(database.db, capture(text, { captureMode: 'import', extension: 'csv' }))
      expect(store.read(snapshot)).toBe(text.replace(KEY, '[redacted]'))
      expect(snapshot.path).toMatch(/\.csv$/)
      expect(snapshot.contentHash).toBe(contentHashOf(text, 'import'))
      // A response is scrubbed harder: anything shaped like a key in a link goes.
      expect(contentHashOf(text, 'api')).not.toBe(snapshot.contentHash)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('never writes or reads outside the archive folder', () => {
    const store = createSnapshotStore(rawDirectory)
    expect(() => store.save(database.db, capture('{"a":1}', { retailerSlug: '../../escaped' }))).toThrow(SnapshotPathError)
    expect(() => store.save(database.db, capture('{"a":1}', { retailerSlug: 'Home Depot' }))).toThrow(SnapshotPathError)
    const snapshot = store.save(database.db, capture('{"a":1}'))
    expect(() => store.read({ ...snapshot, path: '../outside.json' })).toThrow(SnapshotPathError)
    expect(() => store.read({ ...snapshot, path: '/etc/hosts' })).toThrow(SnapshotPathError)
  })

  it('refuses to read an archived response that was changed on disk', () => {
    const store = createSnapshotStore(rawDirectory)
    const snapshot = store.save(database.db, capture('{"a":1}'))
    writeFileSync(path.join(rawDirectory, snapshot.path), '{"a":9}')
    expect(() => store.read(snapshot)).toThrow(SnapshotIntegrityError)
  })
})
