import { z } from 'zod'
import type { PriceFact, StoreSeen } from '@/core/prices/price-fact'
import { describeIssues, type Extracted, extracted, notExtracted, parseProviderJson } from '../result'
import { availabilityAt, canonicalProductUrl, pickImage, TEXT_LIMITS, toPriceFact } from './price'

/** Raise when a change to this parser changes what it writes; old observations are then superseded. */
export const HD_SEARCH_EXTRACTOR_VERSION = 1

export type ListingItem = Readonly<{
  externalId: string
  title: string
  url: string
  brandRaw: string | null
  modelRaw: string | null
  imageUrl: string | null
  rating: number | null
  reviewCount: number | null
  /** Rank on the page, 1 first. */
  position: number
  price: PriceFact
}>

export type ListingPage = Readonly<{
  store: StoreSeen
  /** How many products the whole search has, as the response reports it. */
  totalResults: number | null
  /** The offset of the next page, or null on the last page. */
  nextOffset: number | null
  items: readonly ListingItem[]
  /** Products on the page that lacked a required field. Feeds the drift canary. */
  rejected: number
  /** The item numbers of rejected products, where one could be read: they are still on sale. */
  rejectedIds: readonly string[]
  /** True when the provider said the search matched nothing, as it does for a page past the end. */
  isNoResults: boolean
}>

const optionalText = z.string().trim().min(1).max(TEXT_LIMITS.short).optional().catch(undefined)
const optionalNumber = z.number().optional().catch(undefined)

const itemSchema = z.looseObject({
  product_id: z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^\d+$/)),
  title: z.string().trim().min(1).max(TEXT_LIMITS.title),
  link: z.string(),
  brand: optionalText,
  model_number: optionalText,
  price: optionalNumber,
  price_was: optionalNumber,
  price_badge: optionalText,
  rating: optionalNumber,
  reviews: optionalNumber,
  thumbnails: z.array(z.array(z.string())).optional().catch(undefined),
  pickup: z.looseObject({ quantity: optionalNumber, store_name: optionalText, distance: optionalNumber }).optional().catch(undefined),
})

const idOnlySchema = z.looseObject({ product_id: itemSchema.shape.product_id })

const pageSchema = z.looseObject({
  search_information: z.looseObject({
    total_results: z.number().int().nonnegative().optional(),
    store_id: z.union([z.string(), z.number()]).transform(String).optional(),
    store_name: z.string().optional(),
  }),
  products: z.array(z.unknown()).optional(),
  pagination: z.looseObject({ next: z.string().optional() }).optional(),
})

const NEXT_OFFSET = /[?&]Nao=(\d+)/

const toItem = (raw: unknown, index: number, storeName: string | null): ListingItem | null => {
  const parsed = itemSchema.safeParse(raw)
  if (!parsed.success) return null
  const item = parsed.data
  const url = canonicalProductUrl(item.link)
  if (url === null) return null
  return {
    externalId: item.product_id,
    title: item.title,
    url,
    brandRaw: item.brand ?? null,
    modelRaw: item.model_number ?? null,
    imageUrl: pickImage(item.thumbnails),
    rating: item.rating ?? null,
    reviewCount: item.reviews === undefined ? null : Math.trunc(item.reviews),
    position: index + 1,
    price: toPriceFact({
      price: item.price,
      original: item.price_was,
      promoText: item.price_badge,
      availability: availabilityAt(
        { quantity: item.pickup?.quantity, storeName: item.pickup?.store_name, distance: item.pickup?.distance },
        storeName,
      ),
    }),
  }
}

/** The page a search answers with when it matched nothing. It carries no product and no store. */
const NO_RESULTS_PAGE: ListingPage = Object.freeze({
  store: { id: null, name: null },
  totalResults: null,
  nextOffset: null,
  items: [],
  rejected: 0,
  rejectedIds: [],
  isNoResults: true,
})

/** Parses one page of a Home Depot search. */
export function extractSearchPage(body: string): Extracted<ListingPage> {
  const json = parseProviderJson(body)
  if (!json.ok) return json.code === 'no_results' ? extracted(NO_RESULTS_PAGE) : json
  const page = pageSchema.safeParse(json.value)
  if (!page.success) return notExtracted('schema_mismatch', describeIssues(page.error.issues))
  const raw = page.data.products ?? []
  const storeName = page.data.search_information.store_name ?? null
  const read = raw.map((product, index) => ({ product, item: toItem(product, index, storeName) }))
  const items = read.flatMap(({ item }) => (item === null ? [] : [item]))
  const rejectedIds = read.flatMap(({ product, item }) => {
    const id = item === null ? idOnlySchema.safeParse(product) : null
    return id?.success ? [id.data.product_id] : []
  })
  const next = page.data.pagination?.next?.match(NEXT_OFFSET)?.[1]
  return extracted({
    store: { id: page.data.search_information.store_id ?? null, name: storeName },
    totalResults: page.data.search_information.total_results ?? null,
    nextOffset: next === undefined ? null : Number(next),
    items,
    rejected: raw.length - items.length,
    rejectedIds,
    isNoResults: false,
  })
}
