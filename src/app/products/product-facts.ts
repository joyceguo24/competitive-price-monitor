import type { ProductDetail } from '@/db/queries/product-list'
import { formatDate, formatDateTime } from '@/lib/format'

/** One line of a product's panel: what it is called, and its value as text. */
export type ProductFact = readonly [name: string, value: string]

/**
 * Said of a product the retailer's search no longer returns. The rule is the
 * extract step's: a product is marked so when the newest complete search and
 * the complete search before it both lack it. A pair with such a product is
 * left out of the comparison.
 */
const DELISTED_FACT = 'No longer listed: it was missing from the last two complete searches, and its price is no longer compared.'

/** The facts of a product in the order its panel shows them. A missing fact is said to be missing, never left blank. */
export function productFacts(product: ProductDetail): readonly ProductFact[] {
  // A price sheet gives a date, not a time.
  const seen = product.isHandEntered ? formatDate : formatDateTime
  const listing: readonly ProductFact[] = product.status === 'delisted' ? [['Listing', DELISTED_FACT]] : []
  // A product typed into a price sheet has no page that could be read.
  const detailsFetched: readonly ProductFact[] = product.isHandEntered
    ? []
    : [['Product details fetched', product.detailsFetchedAt === null ? 'Not yet' : formatDateTime(product.detailsFetchedAt)]]
  return [
    ['Retailer', product.retailerName],
    ['Item number', product.externalId],
    ...listing,
    ['Brand', product.brand ?? 'Unknown'],
    ['Model', product.model ?? 'Unknown'],
    ['Barcode (GTIN-14)', product.upc ?? 'Not known'],
    ['Pack quantity', product.packQuantity === null ? 'Not known' : String(product.packQuantity)],
    ['First seen', seen(product.firstSeenAt)],
    ['Last seen', seen(product.lastSeenAt)],
    ...detailsFetched,
    ...Object.entries(product.specifications),
  ]
}
