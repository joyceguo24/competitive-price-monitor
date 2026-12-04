/**
 * Where raw responses come from (design doc 5.1). The acquire stage only
 * knows this interface, so the provider can be swapped and tests run from
 * saved responses without any network.
 */

export type SourceRequest = Readonly<{
  /** The request as stored text, without any credential (see core/sources/serpapi-request). */
  url: string
}>

export type SourceResponse = Readonly<{
  /** The raw response body, with credentials already removed. */
  body: string
  httpStatus: number
}>

export type SourceErrorCode =
  /** The monthly quota is used up. Nothing is retried. */
  | 'quota'
  /** The hourly ceiling was hit. Nothing is retried. */
  | 'rate_limited'
  /** The API key is missing or refused. A configuration fault. */
  | 'auth'
  /** The provider answered with an error, or with something that is not a result. */
  | 'provider_error'
  /** A timeout, a dropped connection or a server error, after the retries. */
  | 'transient'
  /** The request would go to a host this retailer is not allowed to call. */
  | 'host_not_allowed'
  /** The page does not exist (HTTP 404 or 410), or no saved response exists for this request (replay source). */
  | 'not_found'
  /** A site read directly refused us: HTTP 401, 403 or 429, or a bot check or waiting room. Never retried. */
  | 'refused'
  /** The page sends the request where it may not go: another host or port, or a page robots.txt closes. Not followed. */
  | 'redirected_away'

export class SourceError extends Error {
  readonly code: SourceErrorCode
  readonly httpStatus: number | null

  constructor(code: SourceErrorCode, message: string, httpStatus: number | null = null) {
    super(message)
    this.name = 'SourceError'
    this.code = code
    this.httpStatus = httpStatus
  }
}

export type Source = Readonly<{
  fetch: (request: SourceRequest, signal: AbortSignal) => Promise<SourceResponse>
}>
