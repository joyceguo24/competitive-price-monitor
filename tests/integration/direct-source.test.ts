import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDirectReplaySource } from '@/acquire/direct-replay'
import { createDirectSource, type DirectSourceOptions } from '@/acquire/direct-source'
import { SourceError } from '@/acquire/source'

const SITE = 'https://www.fleetfarm.com'
const PAGE = { url: `${SITE}/detail/aa-4-pk/0000000000042` }
const never = new AbortController().signal

type Call = Readonly<{ url: string; init: RequestInit | undefined }>

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise
  } catch (error) {
    return error instanceof SourceError ? { code: error.code, httpStatus: error.httpStatus, message: error.message } : error
  }
  return 'no error'
}

describe('direct source', () => {
  let calls: Call[]
  const answers = (...responses: (Response | Error)[]) => {
    const queue = [...responses]
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init })
      const next = queue.length > 1 ? queue.shift() : queue[0]
      if (next instanceof Error) throw next
      return (next as Response).clone()
    }) as typeof fetch
  }
  const page = (status: number, body = '<html>page</html>', headers: Record<string, string> = {}) => new Response(body, { status, headers })
  const redirect = (location: string, status = 301) => new Response(null, { status, headers: { location } })
  const source = (fetchImpl: typeof fetch, overrides: Partial<DirectSourceOptions> = {}) =>
    createDirectSource({ allowedHosts: ['www.fleetfarm.com'], userAgent: 'price-research-check/0.1', timeoutMs: 1_000, maxResponseBytes: 1_000, maxRedirects: 2, fetchImpl, ...overrides })

  beforeEach(() => {
    calls = []
  })

  it('makes one plain request under the tool name, follows no redirect on its own, and hands back the page', async () => {
    const response = await source(answers(page(200)), {}).fetch(PAGE, never)
    expect(response).toEqual({ body: '<html>page</html>', httpStatus: 200, finalUrl: PAGE.url })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe(PAGE.url)
    expect(calls[0]?.init?.redirect).toBe('manual')
    expect(new Headers(calls[0]?.init?.headers).get('user-agent')).toBe('price-research-check/0.1')
    expect(new Headers(calls[0]?.init?.headers).get('cookie')).toBeNull()
  })

  it('follows a redirect within the allowed host, and names where the page came from', async () => {
    const response = await source(answers(redirect('/detail/aa-4-pk-new/0000000000042'), page(200))).fetch(PAGE, never)
    expect(calls.map((call) => call.url)).toEqual([PAGE.url, `${SITE}/detail/aa-4-pk-new/0000000000042`])
    expect(response.finalUrl).toBe(`${SITE}/detail/aa-4-pk-new/0000000000042`)
  })

  it('follows a redirect only where the request allows it: robots.txt decides', async () => {
    const closed = (url: URL) => !url.pathname.startsWith('/search/')
    expect(await failure(source(answers(redirect('/search/aa'))).fetch({ ...PAGE, mayFollow: closed }, never))).toMatchObject({ code: 'redirected_away' })
    expect(calls).toHaveLength(1)
  })

  it('calls no other port and sends no credentials, even when a redirect names them', async () => {
    // A redirect there is the page's answer, which goes unread; a request that starts there is refused outright.
    expect(await failure(source(answers(redirect('https://www.fleetfarm.com:8443/x'))).fetch(PAGE, never))).toMatchObject({ code: 'redirected_away' })
    expect(await failure(source(answers(page(200))).fetch({ url: 'https://user:secret@www.fleetfarm.com/x' }, never))).toMatchObject({ code: 'host_not_allowed' })
    expect(calls).toHaveLength(1)
  })

  it('never follows a redirect to another host, nor more redirects than allowed', async () => {
    expect(await failure(source(answers(redirect('https://elsewhere.test/x'))).fetch(PAGE, never))).toMatchObject({ code: 'redirected_away' })
    expect(calls).toHaveLength(1)
    calls = []
    expect(await failure(source(answers(redirect('/a'), redirect('/b'), redirect('/c'))).fetch(PAGE, never))).toMatchObject({ code: 'provider_error' })
    expect(calls).toHaveLength(3)
  })

  it('calls no host the retailer may not call, and nothing that is not https', async () => {
    const fetchImpl = answers(page(200))
    expect(await failure(source(fetchImpl).fetch({ url: 'https://elsewhere.test/x' }, never))).toMatchObject({ code: 'host_not_allowed' })
    expect(await failure(source(fetchImpl).fetch({ url: 'http://www.fleetfarm.com/x' }, never))).toMatchObject({ code: 'host_not_allowed' })
    expect(await failure(source(fetchImpl).fetch({ url: 'not a url' }, never))).toMatchObject({ code: 'host_not_allowed' })
    expect(calls).toHaveLength(0)
  })

  it.each([
    [401, 'refused'],
    [403, 'refused'],
    [429, 'refused'],
    [404, 'not_found'],
    [410, 'not_found'],
    [500, 'transient'],
    [503, 'transient'],
    [418, 'provider_error'],
  ])('reads HTTP %i as %s', async (status, code) => {
    expect(await failure(source(answers(page(status))).fetch(PAGE, never))).toMatchObject({ code, httpStatus: status })
  })

  it('reads a bot check or a waiting room as a refusal, whatever its status', async () => {
    expect(await failure(source(answers(page(200, '<title>Just a moment...</title>'))).fetch(PAGE, never))).toMatchObject({ code: 'refused', httpStatus: 200 })
    expect(await failure(source(answers(page(503, '<script>window._cf_chl_opt={}</script>'))).fetch(PAGE, never))).toMatchObject({ code: 'refused', httpStatus: 503 })
    expect(await failure(source(answers(page(200, 'ok', { 'cf-mitigated': 'challenge' }))).fetch(PAGE, never))).toMatchObject({ code: 'refused' })
  })

  it('stops reading a body that unpacks to more than allowed, counting as it arrives', async () => {
    const pieces = Array.from({ length: 5 }, () => new TextEncoder().encode('x'.repeat(400)))
    const stream = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        const next = pieces.shift()
        if (next === undefined) controller.close()
        else controller.enqueue(next)
      },
    })
    const streamed = (async () => new Response(stream, { status: 200 })) as unknown as typeof fetch
    expect(await failure(source(streamed).fetch(PAGE, never))).toMatchObject({ code: 'provider_error', message: 'The response is too large' })
    // Two pieces fit and the third passes the limit: the rest are never read, beyond what the stream holds ready.
    expect(pieces.length).toBeGreaterThan(0)
  })

  it('refuses a page larger than allowed, said or not', async () => {
    expect(await failure(source(answers(page(200, 'x'.repeat(1_001)))).fetch(PAGE, never))).toMatchObject({ code: 'provider_error' })
    expect(await failure(source(answers(page(200, 'x', { 'content-length': '5000' }))).fetch(PAGE, never))).toMatchObject({ code: 'provider_error' })
    // A refusal whose body is too large is still a refusal.
    expect(await failure(source(answers(page(403, 'x'.repeat(1_001)))).fetch(PAGE, never))).toMatchObject({ code: 'refused' })
  })

  it('reads a dropped connection as transient, and passes a cancel through', async () => {
    expect(await failure(source(answers(new TypeError('fetch failed'))).fetch(PAGE, never))).toMatchObject({ code: 'transient' })
    const controller = new AbortController()
    controller.abort()
    const aborting = (async () => {
      throw new DOMException('aborted', 'AbortError')
    }) as unknown as typeof fetch
    expect(await failure(source(aborting).fetch(PAGE, controller.signal))).toBeInstanceOf(DOMException)
  })
})

describe('direct replay source', () => {
  let folder: string

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'direct-replay-'))
  })

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true })
  })

  it('answers each address from its saved page, and every other address as a page that does not exist', async () => {
    const replay = createDirectReplaySource(path.resolve('tests/fixtures/replay/fleetfarm'))
    const robots = await replay.fetch({ url: `${SITE}/robots.txt` }, never)
    expect(robots.body).toContain('Disallow: /search/')
    expect(robots.httpStatus).toBe(200)
    expect(await failure(replay.fetch({ url: `${SITE}/detail/duracell-coppertop-d-batteries-8-pk/0000000202770` }, never))).toMatchObject({ code: 'not_found', httpStatus: 404 })
    expect(await failure(replay.fetch({ url: `${SITE}/nowhere` }, never))).toMatchObject({ code: 'not_found' })
    expect(replay.requests()).toEqual([`${SITE}/robots.txt`, `${SITE}/detail/duracell-coppertop-d-batteries-8-pk/0000000202770`, `${SITE}/nowhere`])
  })

  it('replays each answer as the live source reads it: a refusal, a bot check, a server error, an odd status, and a cancel', async () => {
    writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({
      [`${SITE}/a`]: { file: 'a.html', status: 403 },
      [`${SITE}/b`]: { file: 'b.html', status: 200 },
      [`${SITE}/c`]: { file: 'c.html', status: 502 },
      [`${SITE}/d`]: { file: 'c.html', status: 418 },
    }))
    writeFileSync(path.join(folder, 'b.html'), '<html><head><title>Just a moment...</title></head></html>')
    writeFileSync(path.join(folder, 'c.html'), '<html>Bad gateway</html>')
    const replay = createDirectReplaySource(folder)
    expect(await failure(replay.fetch({ url: `${SITE}/a` }, never))).toMatchObject({ code: 'refused', httpStatus: 403 })
    expect(await failure(replay.fetch({ url: `${SITE}/b` }, never))).toMatchObject({ code: 'refused', httpStatus: 200 })
    expect(await failure(replay.fetch({ url: `${SITE}/c` }, never))).toMatchObject({ code: 'transient', httpStatus: 502 })
    expect(await failure(replay.fetch({ url: `${SITE}/d` }, never))).toMatchObject({ code: 'provider_error', httpStatus: 418 })
    const controller = new AbortController()
    controller.abort()
    await expect(replay.fetch({ url: `${SITE}/a` }, controller.signal)).rejects.toThrow()
  })

  it('refuses a manifest whose file names could leave the folder', () => {
    writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({ [`${SITE}/a`]: { file: '../secret', status: 200 } }))
    expect(() => createDirectReplaySource(folder)).toThrow()
  })
})
