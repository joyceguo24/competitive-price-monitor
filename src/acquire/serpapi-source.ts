import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import type { RemoteAllowance } from '@/core/sources/call-budget'
import { parseRequestSpec } from '@/core/sources/serpapi-request'
import { parseProviderJson } from '@/extract/result'
import { type Logger, redactSecrets } from '@/lib/logger'
import { type Source, SourceError, type SourceRequest, type SourceResponse } from './source'

/**
 * The data API client (design doc 5.5). The key is added here and nowhere
 * else, is sent only to the provider's host, and is removed from everything
 * this module returns or throws.
 */

const PROVIDER_HOST = 'serpapi.com'
const SEARCH_PATH = '/search.json'
const ACCOUNT_PATH = '/account.json'
const OUT_OF_SEARCHES = /run out of searches/i
const REDACTED = '[redacted]'
const MAX_MESSAGE_LENGTH = 200
const HTTP_OK_FROM = 200
const HTTP_OK_TO = 299
const HTTP_UNAUTHORIZED = 401
const HTTP_FORBIDDEN = 403
const HTTP_TOO_MANY_REQUESTS = 429
const HTTP_SERVER_ERROR_FROM = 500

export type SerpApiSourceOptions = Readonly<{
  apiKey: string
  /** Hosts this retailer's acquisition may call. The provider's host must be among them. */
  allowedHosts: readonly string[]
  timeoutMs: number
  /** A larger response is refused. */
  maxResponseBytes: number
  /** Extra attempts after a timeout, a dropped connection or a server error. */
  transientRetries: number
  /** Wait before the first retry; doubled for each one after. */
  retryDelayMs: number
  log: Logger
  fetchImpl?: typeof fetch
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>
}>

export type SerpApiSource = Source &
  Readonly<{
    /** What the account says is left. Free: it does not count as a search. */
    fetchAllowance: (signal: AbortSignal) => Promise<RemoteAllowance>
  }>

const accountSchema = z.looseObject({
  total_searches_left: z.number().int(),
  this_hour_searches: z.number().int().nonnegative().optional(),
  account_rate_limit_per_hour: z.number().int().positive().optional(),
})

/** Parses JSON without ever throwing: a parser error message quotes the text it failed on. */
const parseJsonOrNull = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

const errorMessage = (body: string): string => {
  const parsed = parseJsonOrNull(body)
  const message = typeof parsed === 'object' && parsed !== null ? (parsed as { error?: unknown }).error : undefined
  return typeof message === 'string' ? message : ''
}

export function createSerpApiSource(options: SerpApiSourceOptions): SerpApiSource {
  const fetchImpl = options.fetchImpl ?? fetch
  const sleep = options.sleep ?? ((ms, signal) => delay(ms, undefined, { signal }).then(() => undefined))
  const clean = (text: string): string => redactSecrets(text.split(options.apiKey).join(REDACTED))
  const describe = (text: string): string => clean(text).slice(0, MAX_MESSAGE_LENGTH)

  const assertHostAllowed = (): void => {
    if (!options.allowedHosts.includes(PROVIDER_HOST)) {
      throw new SourceError('host_not_allowed', `This retailer may not call ${PROVIDER_HOST}`)
    }
  }

  const failure = (status: number, body: string): SourceError => {
    const message = describe(errorMessage(body)) || `HTTP ${status}`
    if (status === HTTP_UNAUTHORIZED || status === HTTP_FORBIDDEN) return new SourceError('auth', message, status)
    if (status === HTTP_TOO_MANY_REQUESTS) {
      return new SourceError(OUT_OF_SEARCHES.test(message) ? 'quota' : 'rate_limited', message, status)
    }
    if (status >= HTTP_SERVER_ERROR_FROM) return new SourceError('transient', message, status)
    return new SourceError('provider_error', message, status)
  }

  const isOk = (status: number): boolean => status >= HTTP_OK_FROM && status <= HTTP_OK_TO

  /** The body as text, refused when it is larger than allowed, whether or not its size was declared. */
  const readBody = async (response: Response): Promise<string> => {
    const tooLarge = new SourceError('provider_error', 'The response is too large', response.status)
    if (Number(response.headers.get('content-length') ?? 0) > options.maxResponseBytes) throw tooLarge
    const text = await response.text()
    if (Buffer.byteLength(text) > options.maxResponseBytes) throw tooLarge
    return text
  }

  const didNotComplete = (error: unknown): SourceError =>
    new SourceError('transient', `The request did not complete (${error instanceof Error ? error.name : 'Error'})`)

  /**
   * One HTTP exchange. Never follows a redirect: the key must not travel to
   * another host. A connection that drops while the body is being read is as
   * transient as one that never opened. A refusal is classified by its status
   * even when its body cannot be read: a 429 is never retried as a dropped call.
   */
  const exchange = async (path: string, params: Readonly<Record<string, string>>, signal: AbortSignal): Promise<SourceResponse> => {
    const url = new URL(`https://${PROVIDER_HOST}${path}`)
    url.search = new URLSearchParams({ ...params, api_key: options.apiKey }).toString()
    const limit = AbortSignal.any([signal, AbortSignal.timeout(options.timeoutMs)])
    let response: Response
    try {
      response = await fetchImpl(url, { signal: limit, redirect: 'error' })
    } catch (error) {
      signal.throwIfAborted()
      throw didNotComplete(error)
    }
    const { status } = response
    let raw: string
    try {
      raw = await readBody(response)
    } catch (error) {
      signal.throwIfAborted()
      if (!isOk(status)) throw failure(status, '')
      throw error instanceof SourceError ? error : didNotComplete(error)
    }
    const body = clean(raw)
    if (!isOk(status)) throw failure(status, body)
    return { body, httpStatus: status }
  }

  const withRetries = async (path: string, params: Readonly<Record<string, string>>, signal: AbortSignal): Promise<SourceResponse> => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await exchange(path, params, signal)
      } catch (error) {
        const isRetryable = error instanceof SourceError && error.code === 'transient' && attempt < options.transientRetries
        if (!isRetryable) throw error
        options.log.warn('source_retry', { attempt: attempt + 1, reason: error.message })
        await sleep(options.retryDelayMs * 2 ** attempt, signal)
      }
    }
  }

  return Object.freeze({
    fetch: async (request: SourceRequest, signal: AbortSignal): Promise<SourceResponse> => {
      assertHostAllowed()
      const { engine, params } = parseRequestSpec(request.url)
      const response = await withRetries(SEARCH_PATH, { ...params, engine }, signal)
      // A 200 can still carry an error, or a search the provider could not finish.
      // A search that ran and matched nothing is an answer, not a failure: it is
      // how a page past the end of a search comes back, so it is handed on.
      const checked = parseProviderJson(response.body)
      if (!checked.ok && checked.code !== 'no_results') {
        throw new SourceError('provider_error', describe(checked.detail), response.httpStatus)
      }
      return response
    },

    fetchAllowance: async (signal: AbortSignal): Promise<RemoteAllowance> => {
      assertHostAllowed()
      const response = await withRetries(ACCOUNT_PATH, {}, signal)
      // The account response holds the key and the account's email: only three
      // numbers are ever read from it, and no part of it goes into an error.
      const account = accountSchema.safeParse(parseJsonOrNull(response.body))
      if (!account.success) throw new SourceError('provider_error', 'The account response was not understood')
      const { total_searches_left: searchesLeft, this_hour_searches: usedThisHour, account_rate_limit_per_hour: perHour } = account.data
      const hourlyLeft = usedThisHour === undefined || perHour === undefined ? null : perHour - usedThisHour
      return { searchesLeft, hourlyLeft }
    },
  })
}
