/**
 * A request to the data API, written as text without the API key:
 *
 *   serpapi:home_depot?delivery_zip=10451&nao=0&ps=24&q=batteries&store_id=6891
 *
 * This text is what `fetch_tasks.url` and `snapshots.url` store, so it must be
 * canonical (parameters in a fixed order) and must never carry a credential.
 */

export const SERPAPI_ENGINES = ['home_depot', 'home_depot_product'] as const
export type SerpApiEngine = (typeof SERPAPI_ENGINES)[number]

export type SerpApiRequest = Readonly<{ engine: SerpApiEngine; params: Readonly<Record<string, string>> }>

/** The store every call is pinned to. A zip code alone does not select a store. */
export type StorePin = Readonly<{ storeId: string; zip: string | null }>

const SCHEME = 'serpapi:'
/** Set by the client, never by a stored request. */
const RESERVED_PARAMS: readonly string[] = ['api_key', 'engine', 'output', 'async', 'no_cache']
const OFFSET_PARAM = 'nao'
const DIGITS = /^\d+$/

export class RequestSpecError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RequestSpecError'
  }
}

const isEngine = (value: string): value is SerpApiEngine => (SERPAPI_ENGINES as readonly string[]).includes(value)

export function parseRequestSpec(spec: string): SerpApiRequest {
  if (!spec.startsWith(SCHEME)) throw new RequestSpecError('Not a data API request')
  const parts = spec.slice(SCHEME.length).split('?')
  if (parts.length > 2) throw new RequestSpecError('A request has one "?" at most')
  const [engine, query = ''] = parts
  if (!isEngine(engine)) throw new RequestSpecError('Unknown engine')
  const entries = [...new URLSearchParams(query).entries()]
  const reserved = entries.find(([name]) => RESERVED_PARAMS.includes(name))
  if (reserved !== undefined) throw new RequestSpecError(`A stored request may not set ${reserved[0]}`)
  if (new Set(entries.map(([name]) => name)).size !== entries.length) {
    throw new RequestSpecError('A parameter is given twice')
  }
  return { engine, params: Object.fromEntries(entries) }
}

export function formatRequestSpec(request: SerpApiRequest): string {
  const sorted = Object.entries(request.params).sort(([left], [right]) => left.localeCompare(right))
  return `${SCHEME}${request.engine}?${new URLSearchParams(sorted).toString()}`
}

const pinned = (store: StorePin): Readonly<Record<string, string>> => ({
  store_id: store.storeId,
  ...(store.zip === null ? {} : { delivery_zip: store.zip }),
})

/** One page of a search, for one store. `entrySpec` is a category's entry point, such as `serpapi:home_depot?q=batteries`. */
export function listingRequest(entrySpec: string, store: StorePin, offset: number, pageSize: number): string {
  const entry = parseRequestSpec(entrySpec)
  if (entry.engine !== 'home_depot') throw new RequestSpecError('An entry point must be a search')
  if (!Number.isInteger(offset) || offset < 0) throw new RequestSpecError('The offset must be a whole number')
  const params = { ...entry.params, ...pinned(store), [OFFSET_PARAM]: String(offset), ps: String(pageSize) }
  return formatRequestSpec({ engine: entry.engine, params })
}

/** The product call for one item, for one store. */
export function detailRequest(productId: string, store: StorePin): string {
  if (!DIGITS.test(productId)) throw new RequestSpecError('A product id is all digits')
  return formatRequestSpec({ engine: 'home_depot_product', params: { product_id: productId, ...pinned(store) } })
}

/** The same search at another page offset. */
export function withOffset(spec: string, offset: number): string {
  const request = parseRequestSpec(spec)
  if (!Number.isInteger(offset) || offset < 0) throw new RequestSpecError('The offset must be a whole number')
  return formatRequestSpec({ engine: request.engine, params: { ...request.params, [OFFSET_PARAM]: String(offset) } })
}

/** The page offset of a listing request; 0 when it has none. */
export function offsetOf(spec: string): number {
  const value = parseRequestSpec(spec).params[OFFSET_PARAM] ?? '0'
  if (!DIGITS.test(value)) throw new RequestSpecError('The offset must be a whole number')
  return Number(value)
}
