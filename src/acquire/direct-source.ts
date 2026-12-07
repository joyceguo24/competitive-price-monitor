import { looksLikeBotCheck } from '@/extract/bot-check'
import { SourceError, type SourceRequest, type SourceResponse } from './source'

/**
 * Reads a retailer's own pages (decision 21, and decision 12 before it): one
 * plain request at a time, under the tool's own name, to the hosts the
 * retailer is allowed and nowhere else. A redirect is followed only to an
 * allowed host. A refusal of any kind (401, 403, 429, a bot check, a waiting
 * room) is never retried and never worked around: the caller stops.
 * Pacing and robots.txt are the caller's: this module makes the one request it
 * is given.
 */

export type DirectResponse = SourceResponse & Readonly<{ finalUrl: string }>

/** A request, and what decides whether an address it is redirected to may be asked for: the site's robots.txt. */
export type DirectRequest = SourceRequest & Readonly<{ mayFollow?: (url: URL) => boolean }>

export type DirectSource = Readonly<{
  fetch: (request: DirectRequest, signal: AbortSignal) => Promise<DirectResponse>
}>

export type DirectSourceOptions = Readonly<{
  /** Hosts this retailer's collection may call. */
  allowedHosts: readonly string[]
  /** Sent with every request. It names the tool and carries nothing personal. */
  userAgent: string
  timeoutMs: number
  /** A larger response is refused, not stored. */
  maxResponseBytes: number
  maxRedirects: number
  fetchImpl?: typeof fetch
}>

const HTTP_OK_FROM = 200
const HTTP_OK_TO = 299
const HTTP_REDIRECT_FROM = 300
const HTTP_REDIRECT_TO = 399
const HTTP_UNAUTHORIZED = 401
const HTTP_FORBIDDEN = 403
const HTTP_NOT_FOUND = 404
const HTTP_GONE = 410
const HTTP_TOO_MANY_REQUESTS = 429
const HTTP_SERVER_ERROR_FROM = 500
const ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8'
/** Cloudflare sets this header on an answer that is a challenge rather than the page. */
const MITIGATED_HEADER = 'cf-mitigated'
const REFUSING_STATUSES: readonly number[] = [HTTP_UNAUTHORIZED, HTTP_FORBIDDEN, HTTP_TOO_MANY_REQUESTS]

const isOk = (status: number): boolean => status >= HTTP_OK_FROM && status <= HTTP_OK_TO
const isRedirect = (status: number): boolean => status >= HTTP_REDIRECT_FROM && status <= HTTP_REDIRECT_TO

/**
 * Stops a body that will not be read, so its connection is free. Not waited
 * for: a body shared with a copy of the response only ends once the copy's
 * does, and nothing here depends on it.
 */
const letGo = (body: ReadableStream<Uint8Array> | null): void => {
  void body?.cancel().catch(() => undefined)
}

const didNotComplete = (error: unknown): SourceError =>
  new SourceError('transient', `The request did not complete (${error instanceof Error ? error.name : 'Error'})`)

export function createDirectSource(options: DirectSourceOptions): DirectSource {
  const fetchImpl = options.fetchImpl ?? fetch

  /** The address, if this retailer may call it: https, on an allowed host, on the standard port, with no credentials in it. */
  const allowedUrl = (text: string, base?: string): URL => {
    let url: URL
    try {
      url = new URL(text, base)
    } catch {
      throw new SourceError('host_not_allowed', 'The address is not a valid URL')
    }
    const isPlain = url.port === '' && url.username === '' && url.password === ''
    if (url.protocol !== 'https:' || !options.allowedHosts.includes(url.hostname) || !isPlain) {
      throw new SourceError('host_not_allowed', `This retailer may not call ${url.protocol === 'https:' ? url.host : `${url.protocol} addresses`}`)
    }
    return url
  }

  /**
   * The body as text, counted as it arrives. The size a response declares is
   * the compressed size, and a compressed body can unpack to far more than it
   * says: reading stops as soon as the unpacked bytes pass the limit.
   */
  const readBody = async (response: Response): Promise<string> => {
    const tooLarge = new SourceError('provider_error', 'The response is too large', response.status)
    if (Number(response.headers.get('content-length') ?? 0) > options.maxResponseBytes) {
      letGo(response.body)
      throw tooLarge
    }
    if (response.body === null) return ''
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.byteLength
      if (size > options.maxResponseBytes) {
        void reader.cancel().catch(() => undefined)
        throw tooLarge
      }
      chunks.push(part.value)
    }
    return new TextDecoder().decode(Buffer.concat(chunks))
  }

  /** What an answer that is not the page means. A refusal is told apart from a page that is simply not there. */
  const failure = (status: number, url: URL): SourceError => {
    if (REFUSING_STATUSES.includes(status)) return new SourceError('refused', `${url.hostname} refused the request (HTTP ${status})`, status)
    if (status === HTTP_NOT_FOUND || status === HTTP_GONE) return new SourceError('not_found', `The page does not exist (HTTP ${status})`, status)
    if (status >= HTTP_SERVER_ERROR_FROM) return new SourceError('transient', `The site answered with an error (HTTP ${status})`, status)
    return new SourceError('provider_error', `Unexpected answer (HTTP ${status})`, status)
  }

  const exchange = async (url: URL, signal: AbortSignal): Promise<Response> => {
    try {
      return await fetchImpl(url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(options.timeoutMs)]),
        redirect: 'manual',
        headers: { 'user-agent': options.userAgent, accept: ACCEPT },
      })
    } catch (error) {
      signal.throwIfAborted()
      throw didNotComplete(error)
    }
  }

  const settle = async (response: Response, url: URL, signal: AbortSignal): Promise<DirectResponse> => {
    if (response.headers.get(MITIGATED_HEADER) !== null) {
      letGo(response.body)
      throw new SourceError('refused', `${url.hostname} answered with a bot check`, response.status)
    }
    let body: string
    try {
      body = await readBody(response)
    } catch (error) {
      signal.throwIfAborted()
      if (!isOk(response.status)) throw failure(response.status, url)
      throw error instanceof SourceError ? error : didNotComplete(error)
    }
    if (looksLikeBotCheck(body)) throw new SourceError('refused', `${url.hostname} answered with a bot check or a waiting room`, response.status)
    if (!isOk(response.status)) throw failure(response.status, url)
    return { body, httpStatus: response.status, finalUrl: url.toString() }
  }

  const follow = async (url: URL, hops: number, request: DirectRequest, signal: AbortSignal): Promise<DirectResponse> => {
    const response = await exchange(url, signal)
    const location = response.headers.get('location')
    if (!isRedirect(response.status) || location === null) return settle(response, url, signal)
    // The body of a redirect says nothing; it is let go so the connection is free.
    letGo(response.body)
    if (hops >= options.maxRedirects) throw new SourceError('provider_error', `More than ${options.maxRedirects} redirects`, response.status)
    // Checked before it is followed: a redirect never takes a request to a host the retailer may not call, nor to a page its robots.txt closes.
    // That is the page's own answer, not a fault of the request: only the one page goes unread.
    let next: URL
    try {
      next = allowedUrl(location, url.toString())
    } catch {
      throw new SourceError('redirected_away', 'The page redirects to an address this retailer may not call', response.status)
    }
    if (request.mayFollow !== undefined && !request.mayFollow(next)) {
      throw new SourceError('redirected_away', `The page redirects to ${next.pathname}, which robots.txt does not allow`, response.status)
    }
    return follow(next, hops + 1, request, signal)
  }

  return Object.freeze({
    // Async, so a refused address rejects the promise like any other failure instead of throwing on the spot.
    fetch: async (request: DirectRequest, signal: AbortSignal): Promise<DirectResponse> => follow(allowedUrl(request.url), 0, request, signal),
  })
}
