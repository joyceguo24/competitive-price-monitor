/**
 * Parsers are pure: response text in, typed records or a typed failure out.
 * No network, no database (design doc 5.6).
 */

export type ExtractFailureCode =
  /** The text is not JSON at all. */
  | 'invalid_json'
  /** The provider answered with an error instead of data. */
  | 'provider_error'
  /** The provider ran the search and it matched nothing: the answer to a page past the end. */
  | 'no_results'
  /** JSON, but not the shape this parser was written for. */
  | 'schema_mismatch'

export type Extracted<T> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; code: ExtractFailureCode; detail: string }>

export const extracted = <T>(value: T): Extracted<T> => ({ ok: true, value })

export const notExtracted = (code: ExtractFailureCode, detail: string): Extracted<never> => ({ ok: false, code, detail })

const SUCCESS = 'Success'
/** The provider's wording for a search that ran and found nothing ("... hasn't returned any results for this query."). */
const NO_RESULTS = /hasn.t returned any results/i
const MAX_DETAIL_LENGTH = 300

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The checks every response of this provider passes before its own parser sees it. */
export function parseProviderJson(body: string): Extracted<Record<string, unknown>> {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return notExtracted('invalid_json', 'The response is not JSON')
  }
  if (!isRecord(parsed)) return notExtracted('schema_mismatch', 'The response is not a JSON object')
  if (typeof parsed.error === 'string') {
    return notExtracted(NO_RESULTS.test(parsed.error) ? 'no_results' : 'provider_error', parsed.error.slice(0, MAX_DETAIL_LENGTH))
  }
  const metadata = parsed.search_metadata
  const status = isRecord(metadata) ? metadata.status : undefined
  if (status !== SUCCESS) return notExtracted('provider_error', `The search status is ${String(status)}`)
  return extracted(parsed)
}

/** A short, safe description of why a schema did not match: field paths, never values. */
export function describeIssues(issues: readonly Readonly<{ path: readonly PropertyKey[]; message: string }>[]): string {
  return issues
    .slice(0, 5)
    .map((issue) => `${issue.path.map(String).join('.') || '(root)'}: ${issue.message}`)
    .join('; ')
    .slice(0, MAX_DETAIL_LENGTH)
}
