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
  /** No saved response exists for this request (replay source only). */
  | 'not_found'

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
