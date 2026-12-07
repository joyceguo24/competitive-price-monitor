/**
 * What one response says about one product's price. A price exists only when
 * the status is `ok`; every other status says why there is none.
 */

export const PRICE_STATUSES = ['ok', 'hidden', 'range', 'unavailable', 'parse_failed'] as const
export type PriceStatus = (typeof PRICE_STATUSES)[number]

export const AVAILABILITIES = ['in_stock', 'out_of_stock', 'limited', 'unknown'] as const
export type Availability = (typeof AVAILABILITIES)[number]

export type PriceFact = Readonly<{
  priceStatus: PriceStatus
  /** What a shopper pays now, in cents. Null unless the status is `ok`. */
  priceCents: number | null
  /** The list or "was" price, in cents. */
  regularPriceCents: number | null
  isPromo: boolean
  promoText: string | null
  availability: Availability
}>

/** The store a response says it was read for. */
export type StoreSeen = Readonly<{ id: string | null; name: string | null }>

export type StoreVerdict = 'ok' | 'wrong_store'

/**
 * A response counts for a store only if it names that store. A missing id is
 * as bad as a wrong one: an unpinned call silently returns another store's
 * prices. The name is compared only when both sides have one.
 */
export function checkStore(expected: Readonly<{ id: string; name: string | null }>, seen: StoreSeen): StoreVerdict {
  if (seen.id !== expected.id) return 'wrong_store'
  if (expected.name !== null && seen.name !== null && seen.name !== expected.name) return 'wrong_store'
  return 'ok'
}
