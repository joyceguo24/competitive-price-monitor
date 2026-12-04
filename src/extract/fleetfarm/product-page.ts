import { z } from 'zod'
import { normalizeGtin } from '@/core/gtin/gtin'
import { centsFromApiNumber } from '@/core/money/money'
import type { Availability, PriceFact } from '@/core/prices/price-fact'
import { describeIssues, extracted, notExtracted, type Extracted } from '../result'

/**
 * Reads a Fleet Farm product page (fleetfarm.com/detail/...). Pure: HTML in,
 * one product and its price out. Only what the page states for machines is
 * read: its JSON-LD `Product` (name, brand, model, barcode, offer) and, for a
 * page without one, its title and canonical address. The price is the site's
 * own online price; the page names no store.
 */

/** 2: a name that leaves the brand out gets it in front, as the page's own title has it. */
export const FF_PRODUCT_EXTRACTOR_VERSION = 2

export type FleetFarmProduct = Readonly<{
  /** Fleet Farm's item number, 13 digits with leading zeros. */
  externalId: string
  title: string
  url: string
  brandRaw: string | null
  modelRaw: string | null
  /** The first valid barcode the page gives, as GTIN-14. */
  upc: string | null
  /** Every barcode the page gives, as written. */
  upcRaw: string | null
  imageUrl: string | null
  rating: number | null
  reviewCount: number | null
  price: PriceFact
  /** False for a page that names a product but carries no data for it, and so no price. */
  hasProductData: boolean
}>

const LIMITS = Object.freeze({ title: 500, short: 300, link: 2_000 })
const SITE_HOST = 'www.fleetfarm.com'
const PRODUCT_PATH = /^\/detail\/[^/]+\/([0-9A-Za-z-]{1,40})\/?$/
const ITEM_NUMBER = /^[0-9A-Za-z-]{1,40}$/
// The page is the site's to write, up to 5 MB: its parts are found by searching for fixed text, never by a
// pattern that could be made to backtrack.
const LD_JSON_TYPE = 'application/ld+json'
const SCRIPT_OPEN = '<script'
const SCRIPT_CLOSE = '</script>'
const TITLE = ['<title>', '</title>'] as const
const OG_TITLE = ['<meta property="og:title" content="', '"'] as const
const OG_IMAGE = ['<meta property="og:image" content="', '"'] as const
const CANONICAL = ['<link rel="canonical" href="', '"'] as const
/** Applied to a title already cut to size, with its runs of spaces made single. */
const SITE_SUFFIX = / ?\| ?Fleet Farm$/
/** How deep a JSON-LD block is searched for its product: real ones are two levels deep. */
const MAX_NODE_DEPTH = 16
const MAX_CODE_POINT = 0x10ffff
/** The full name the page's own data gives, where its head title is cut short ("… - 12…"). */
const PAYLOAD_NAME = /\\"productName\\":\\"((?:[^"\\]|\\[^"]){1,500}?)\\"/
const TRUNCATED = /…$/
const SCHEMA_ORG = /^https?:\/\/schema\.org\//
const USD = 'USD'

const AVAILABILITY: Readonly<Record<string, Availability>> = {
  InStock: 'in_stock',
  InStoreOnly: 'in_stock',
  OnlineOnly: 'in_stock',
  LimitedAvailability: 'limited',
  OutOfStock: 'out_of_stock',
  SoldOut: 'out_of_stock',
  Discontinued: 'out_of_stock',
  BackOrder: 'out_of_stock',
  PreOrder: 'out_of_stock',
  PreSale: 'out_of_stock',
}

const numberish = z.union([z.number(), z.string().trim().regex(/^\d+(?:\.\d+)?$/).transform(Number)])

const offerSchema = z.looseObject({
  price: numberish.optional(),
  lowPrice: numberish.optional(),
  highPrice: numberish.optional(),
  priceCurrency: z.string().optional(),
  availability: z.string().optional(),
})

const productSchema = z.looseObject({
  name: z.string().trim().min(1),
  url: z.string().optional(),
  sku: z.string().trim().optional(),
  productID: z.string().trim().optional(),
  gtin13: z.string().optional(),
  gtin12: z.string().optional(),
  gtin14: z.string().optional(),
  gtin: z.string().optional(),
  mpn: z.string().trim().optional(),
  brand: z.union([z.string(), z.looseObject({ name: z.string().optional() })]).optional(),
  image: z.union([z.string(), z.array(z.string())]).optional(),
  offers: z.union([offerSchema, z.array(offerSchema)]).optional(),
  aggregateRating: z.looseObject({ ratingValue: numberish.optional(), reviewCount: numberish.optional(), ratingCount: numberish.optional() }).optional(),
})

type Offer = z.infer<typeof offerSchema>
type ProductNode = z.infer<typeof productSchema>

const ENTITIES: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
])

/** A numeric character reference as its character; one past the last code point is kept as it was written. */
const fromCode = (code: number, whole: string): string => (Number.isInteger(code) && code >= 0 && code <= MAX_CODE_POINT ? String.fromCodePoint(code) : whole)

/** Decodes the character references a page's head uses. */
const decodeHtml = (text: string): string =>
  text.replace(/&(#x[0-9a-f]{1,8}|#\d{1,10}|[a-z]{1,10});/gi, (whole, name: string) => {
    if (name.startsWith('#x') || name.startsWith('#X')) return fromCode(Number.parseInt(name.slice(2), 16), whole)
    if (name.startsWith('#')) return fromCode(Number(name.slice(1)), whole)
    return ENTITIES.get(name.toLowerCase()) ?? whole
  })

/** The text between the first `open` and the `close` after it; undefined when either is missing. */
function between(html: string, [open, close]: readonly [string, string]): string | undefined {
  const start = html.indexOf(open)
  if (start < 0) return undefined
  const end = html.indexOf(close, start + open.length)
  return end < 0 ? undefined : html.slice(start + open.length, end)
}

/** The contents of every JSON-LD script of the page, in order. */
function ldJsonBlocks(html: string): readonly string[] {
  const blocks: string[] = []
  for (let from = 0; ; ) {
    const open = html.indexOf(SCRIPT_OPEN, from)
    const tagEnd = open < 0 ? -1 : html.indexOf('>', open)
    const close = tagEnd < 0 ? -1 : html.indexOf(SCRIPT_CLOSE, tagEnd)
    if (close < 0) return blocks
    if (html.slice(open, tagEnd).includes(LD_JSON_TYPE)) blocks.push(html.slice(tagEnd + 1, close))
    from = close + SCRIPT_CLOSE.length
  }
}

const bounded = (text: string | undefined, limit: number): string | null => {
  const trimmed = text?.replace(/\s+/g, ' ').trim() ?? ''
  return trimmed === '' ? null : trimmed.slice(0, limit)
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Every node of a JSON-LD block: the block itself, the members of a list, and those of an `@graph`, to a set depth. */
const nodesOf = (value: unknown, depth = 0): readonly Record<string, unknown>[] => {
  if (depth > MAX_NODE_DEPTH) return []
  const deeper = (item: unknown) => nodesOf(item, depth + 1)
  if (Array.isArray(value)) return value.flatMap(deeper)
  if (!isRecord(value)) return []
  const graph = value['@graph']
  return [value, ...(Array.isArray(graph) ? graph.flatMap(deeper) : [])]
}

const isProduct = (node: Record<string, unknown>): boolean => {
  const type = node['@type']
  return type === 'Product' || (Array.isArray(type) && type.includes('Product'))
}

const findProductNode = (html: string): Record<string, unknown> | null =>
  ldJsonBlocks(html).flatMap((block) => nodesOf(parseJson(block))).find(isProduct) ?? null

/** A product page on Fleet Farm's own site, as a canonical address; null for anything else. */
const productAddress = (text: string | undefined): Readonly<{ url: string; itemNumber: string }> | null => {
  if (text === undefined) return null
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  const match = PRODUCT_PATH.exec(url.pathname)
  if (url.protocol !== 'https:' || url.hostname !== SITE_HOST || match === null) return null
  return { url: `https://${SITE_HOST}${url.pathname}`.slice(0, LIMITS.link), itemNumber: match[1] ?? '' }
}

const availabilityOf = (value: string | undefined): Availability => {
  const name = value?.replace(SCHEMA_ORG, '') ?? ''
  return Object.hasOwn(AVAILABILITY, name) ? (AVAILABILITY[name] ?? 'unknown') : 'unknown'
}

const toCents = (dollars: number | undefined): number | null => {
  if (dollars === undefined) return null
  try {
    const value = centsFromApiNumber(dollars)
    return value > 0 ? value : null
  } catch {
    return null
  }
}

const NO_PRICE = Object.freeze({ priceCents: null, regularPriceCents: null, isPromo: false, promoText: null })

/**
 * The price an offer states. One price is a price; a low and a high price
 * that differ belong to a page selling several variants, so no single price
 * is the product's. An offer in another currency, or with an amount that is
 * not a price, is a reading that failed.
 */
function priceOfOffer(offer: Offer): PriceFact {
  const availability = availabilityOf(offer.availability)
  if (offer.priceCurrency !== undefined && offer.priceCurrency !== USD) return { ...NO_PRICE, priceStatus: 'parse_failed', availability }
  const stated = offer.price ?? (offer.lowPrice !== undefined && offer.lowPrice === offer.highPrice ? offer.lowPrice : undefined)
  if (stated === undefined) {
    const isRange = offer.lowPrice !== undefined || offer.highPrice !== undefined
    return { ...NO_PRICE, priceStatus: isRange ? 'range' : 'hidden', availability }
  }
  const priceCents = toCents(stated)
  if (priceCents === null) return { ...NO_PRICE, priceStatus: 'parse_failed', availability }
  return { ...NO_PRICE, priceStatus: 'ok', priceCents, availability }
}

function priceOf(offers: ProductNode['offers']): PriceFact {
  const list = offers === undefined ? [] : Array.isArray(offers) ? offers : [offers]
  const [first] = list
  if (first === undefined) return { ...NO_PRICE, priceStatus: 'unavailable', availability: 'unknown' }
  const readings = list.map(priceOfOffer)
  const prices = new Set(readings.map((reading) => reading.priceCents))
  // Several offers that do not agree are several variants, as a low and a high price are.
  if (readings.every((reading) => reading.priceStatus === 'ok') && prices.size > 1) return { ...NO_PRICE, priceStatus: 'range', availability: readings[0]?.availability ?? 'unknown' }
  return readings[0] ?? priceOfOffer(first)
}

/** The first barcode that checks out, from fields that may hold several separated by commas. */
function barcodeOf(node: ProductNode): Readonly<{ upc: string | null; upcRaw: string | null }> {
  const written = [node.gtin13, node.gtin12, node.gtin14, node.gtin].filter((value): value is string => value !== undefined && value.trim() !== '')
  const candidates = written.flatMap((value) => value.split(/[\s,;]+/)).filter((value) => value !== '')
  const valid = candidates.map(normalizeGtin).find((result) => result.ok)
  return { upc: valid !== undefined && valid.ok ? valid.gtin14 : null, upcRaw: bounded(written.join(','), LIMITS.short) }
}

const brandOf = (brand: ProductNode['brand']): string | null => bounded(typeof brand === 'string' ? brand : brand?.name, LIMITS.short)

/**
 * The product's name as a shopper reads it on the page: Fleet Farm's data
 * names "Coppertop AA Batteries - 20 Pk" and its page title "Duracell
 * Coppertop AA Batteries - 20 Pk". A name that already opens with the brand is
 * kept as it is.
 */
const titleOf = (name: string, brand: string | null): string => {
  const isNamed = brand === null || name.toLowerCase().startsWith(brand.toLowerCase())
  return (isNamed ? name : `${brand} ${name}`).slice(0, LIMITS.title)
}

/** An image address the dashboard could show: https only. */
function imageAddress(text: string | undefined): string | null {
  if (text === undefined) return null
  try {
    const url = new URL(text.trim())
    return url.protocol === 'https:' ? url.toString().slice(0, LIMITS.link) : null
  } catch {
    return null
  }
}

const firstImage = (image: ProductNode['image']): string | null => imageAddress(Array.isArray(image) ? image[0] : image)

const ratingOf = (node: ProductNode): Readonly<{ rating: number | null; reviewCount: number | null }> => {
  const value = node.aggregateRating?.ratingValue
  const count = node.aggregateRating?.reviewCount ?? node.aggregateRating?.ratingCount
  return {
    rating: value !== undefined && value >= 0 && value <= 5 ? value : null,
    reviewCount: count !== undefined && Number.isInteger(count) && count >= 0 ? count : null,
  }
}

function fromProductNode(raw: Record<string, unknown>, html: string, requestUrl: string): Extracted<FleetFarmProduct> {
  const parsed = productSchema.safeParse(raw)
  if (!parsed.success) return notExtracted('schema_mismatch', describeIssues(parsed.error.issues))
  const node = parsed.data
  const address = addressOf(html, requestUrl, node.url)
  const itemNumber = node.sku ?? node.productID ?? address?.itemNumber
  if (itemNumber === undefined || !ITEM_NUMBER.test(itemNumber)) return notExtracted('schema_mismatch', 'The product has no item number')
  if (address === null) return notExtracted('schema_mismatch', 'The product has no address on the site')
  const brand = brandOf(node.brand)
  return extracted({
    externalId: itemNumber,
    title: titleOf(bounded(node.name, LIMITS.title) ?? '', brand),
    url: address.url,
    brandRaw: brand,
    modelRaw: bounded(node.mpn, LIMITS.short),
    ...barcodeOf(node),
    imageUrl: firstImage(node.image),
    ...ratingOf(node),
    price: priceOf(node.offers),
    hasProductData: true,
  })
}

/**
 * The product page this is. A page whose canonical link names something
 * other than a product page (a list it now leads to) is not one, whatever
 * address was asked for; without a canonical link, the data's own address or
 * the one asked for stands.
 */
function addressOf(html: string, requestUrl: string, dataUrl?: string): ReturnType<typeof productAddress> {
  const canonical = between(html, CANONICAL)
  if (canonical !== undefined && canonical.trim() !== '') return productAddress(decodeHtml(canonical))
  return productAddress(dataUrl) ?? productAddress(requestUrl)
}

/** The name in the page's own data, unescaped; null when there is none or it cannot be read. */
const payloadName = (html: string): string | null => {
  const escaped = PAYLOAD_NAME.exec(html)?.[1]
  if (escaped === undefined) return null
  // The data sits in a script's string: its escapes (\u0026 for "&") are a JSON string's.
  const unescaped = parseJson(`"${escaped}"`)
  return typeof unescaped === 'string' ? unescaped : null
}

/**
 * The page's title. A head title cut short ("Energizer Ultimate Lithium AAA
 * Batteries - 12…") is completed from the name in the page's own data, which
 * leaves the brand out: the brand is what the head title has in front of it.
 */
function headTitle(html: string): string | null {
  const heading = between(html, OG_TITLE) ?? between(html, TITLE)
  const shown = heading === undefined ? null : (bounded(decodeHtml(heading), LIMITS.title + LIMITS.short)?.replace(SITE_SUFFIX, '') ?? null)
  if (shown === null || !TRUNCATED.test(shown)) return shown
  const name = payloadName(html)
  const start = name === null ? -1 : shown.indexOf(name.slice(0, Math.min(name.length, 12)))
  if (name === null || start < 0) return shown
  return `${shown.slice(0, start)}${name}`.trim()
}

/** A page that names a product in its head but states no data for it: the product shows no price. */
function fromPageHead(html: string, requestUrl: string): Extracted<FleetFarmProduct> {
  const address = addressOf(html, requestUrl)
  const title = bounded(headTitle(html) ?? undefined, LIMITS.title)
  if (address === null || title === null) return notExtracted('schema_mismatch', 'The page names no product')
  const image = between(html, OG_IMAGE)
  return extracted({
    externalId: address.itemNumber,
    title,
    url: address.url,
    brandRaw: null,
    modelRaw: null,
    upc: null,
    upcRaw: null,
    imageUrl: imageAddress(image === undefined ? undefined : decodeHtml(image)),
    rating: null,
    reviewCount: null,
    price: { ...NO_PRICE, priceStatus: 'unavailable', availability: 'unknown' },
    hasProductData: false,
  })
}

export function extractProductPage(html: string, requestUrl: string): Extracted<FleetFarmProduct> {
  const node = findProductNode(html)
  return node === null ? fromPageHead(html, requestUrl) : fromProductNode(node, html, requestUrl)
}
