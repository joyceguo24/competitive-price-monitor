import { cents, formatCents } from '@/core/money/money'
import type { Availability, PriceStatus } from '@/core/prices/price-fact'
import type { LatestPrice } from '@/db/queries/product-list'

export const PRICE_STATUS_LABELS: Readonly<Record<PriceStatus, string>> = {
  ok: 'Price shown',
  hidden: 'Price hidden',
  range: 'Price range',
  unavailable: 'Unavailable',
  parse_failed: 'Could not read price',
}

export const AVAILABILITY_LABELS: Readonly<Record<Availability, string>> = {
  in_stock: 'In stock',
  out_of_stock: 'Out of stock',
  limited: 'Limited stock',
  unknown: 'Stock not shown',
}

/** A stored amount in cents as dollars and cents. */
export const moneyText = (amountCents: number): string => formatCents(cents(amountCents))

type Priced = Pick<LatestPrice, 'priceStatus' | 'priceCents'>

/** A price as text, or why there is none. Never a guess. */
export function priceText(price: Priced | null): string {
  if (price === null) return 'No price recorded'
  return price.priceStatus === 'ok' && price.priceCents !== null ? moneyText(price.priceCents) : PRICE_STATUS_LABELS[price.priceStatus]
}
