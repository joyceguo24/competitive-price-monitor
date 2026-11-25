import { centsFromApiNumber } from '@/core/money/money'
import type { Availability, PriceFact } from '@/core/prices/price-fact'

/** What the two Home Depot responses say about price, in one shape. */
export type PriceInput = Readonly<{
  price: number | undefined
  /** The "was" price, when the item is on promotion. */
  original: number | undefined
  promoText: string | undefined
  availability: Availability
}>

const toCents = (dollars: number): number | null => {
  try {
    const value = centsFromApiNumber(dollars)
    return value > 0 ? value : null
  } catch {
    return null
  }
}

export function toPriceFact(input: PriceInput): PriceFact {
  const none = { priceCents: null, regularPriceCents: null, isPromo: false, promoText: null }
  // Home Depot leaves the price out when it is only shown in the cart.
  if (input.price === undefined) return { ...none, priceStatus: 'hidden', availability: input.availability }
  const priceCents = toCents(input.price)
  if (priceCents === null) return { ...none, priceStatus: 'parse_failed', availability: input.availability }
  const original = input.original === undefined ? null : toCents(input.original)
  const isPromo = original !== null && original > priceCents
  return {
    priceStatus: 'ok',
    priceCents,
    regularPriceCents: isPromo ? original : null,
    isPromo,
    promoText: isPromo ? (input.promoText?.trim() || null) : null,
    availability: input.availability,
  }
}

/** Where a stock figure in a response comes from. */
export type StockReport = Readonly<{
  quantity: number | undefined
  /** The store the quantity belongs to, when the response names it. */
  storeName: string | undefined
  /** Miles from the pinned store to that store; 0 is the pinned store itself. */
  distance: number | undefined
}>

/**
 * True when the stock figure is another store's. Home Depot offers pickup at
 * a nearby store only when the pinned store has none, and then reports that
 * store's name, distance and quantity in place of ours.
 */
export function isStockElsewhere(report: StockReport, pinnedStoreName: string | null): boolean {
  if (report.distance !== undefined && report.distance > 0) return true
  return report.storeName !== undefined && pinnedStoreName !== null && report.storeName !== pinnedStoreName
}

/**
 * Stock at the pinned store. No quantity means the item is not stocked there
 * (ship to store or online only). A quantity held by another store is not
 * ours: the pinned store has none. Stock with neither a store name nor a
 * distance could be anyone's, so it says nothing.
 */
export function availabilityAt(report: StockReport, pinnedStoreName: string | null): Availability {
  if (report.quantity === undefined) return 'unknown'
  if (report.quantity > 0 && report.storeName === undefined && report.distance === undefined) return 'unknown'
  if (isStockElsewhere(report, pinnedStoreName)) return 'out_of_stock'
  return report.quantity > 0 ? 'in_stock' : 'out_of_stock'
}

const PRODUCT_HOSTS: readonly string[] = ['www.homedepot.com', 'homedepot.com']
const SECURE = 'https:'

/** Limits on text taken from a response, so a malformed one cannot fill the database or the page. */
export const TEXT_LIMITS = Object.freeze({ title: 500, short: 300, link: 2_000, specificationValue: 2_000, specifications: 300 })

const parseUrl = (text: string): URL | null => {
  try {
    return new URL(text)
  } catch {
    return null
  }
}

/**
 * The address of a product page without tracking parameters, or null unless
 * it is a secure Home Depot address. The dashboard links to it, so a response
 * must not be able to point that link anywhere else.
 */
export function canonicalProductUrl(link: string): string | null {
  const url = link.length > TEXT_LIMITS.link ? null : parseUrl(link)
  if (url === null || url.protocol !== SECURE || !PRODUCT_HOSTS.includes(url.hostname)) return null
  return `${url.origin}${url.pathname}`
}

/** The largest image of the first group (sizes are listed smallest first), if it is a secure address. */
export function pickImage(groups: readonly (readonly string[])[] | undefined): string | null {
  const image = groups?.[0]?.at(-1)
  if (image === undefined || image.length > TEXT_LIMITS.link) return null
  return parseUrl(image)?.protocol === SECURE ? image : null
}
