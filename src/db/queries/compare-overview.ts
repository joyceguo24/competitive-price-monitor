import { and, desc, eq, inArray, isNull, lte } from 'drizzle-orm'
import { gapHistogram, type HistogramBin, type OverviewRow, type SizeSummary, summarizeBySize } from '@/core/compare/overview'
import type { Executor } from '../connection'
import { productAttributesSchema, readJsonColumn } from '../json-columns'
import { comparisons, matches, priceObservations, products, retailers } from '../schema'

/**
 * What the Compare page draws above its table (design doc 9.4): each size's
 * price per cell on both sides, the spread of the gaps, and for one product,
 * the prices of every product of the competitor it was matched with.
 */

export type CompareOverview = Readonly<{
  bySize: readonly SizeSummary[]
  histogram: readonly HistogramBin[]
  /** Rows in the figures, of which the histogram counts the gaps. */
  counted: number
}>

export type HistogramSettings = Readonly<{ widthBps: number; limitBps: number }>

const sizeOf = (attributes: string | null): string | null => (attributes === null ? null : (readJsonColumn(productAttributesSchema, attributes)?.size.value ?? null))

/** Our retailer's name: the one switched on whose prices are ours. */
export function ourRetailerName(executor: Executor): string | null {
  return (
    executor
      .select({ name: retailers.name })
      .from(retailers)
      .where(and(eq(retailers.role, 'self'), eq(retailers.isActive, true)))
      .orderBy(retailers.id)
      .get()?.name ?? null
  )
}

export function loadCompareOverview(executor: Executor, runId: number, competitorRetailerId: number, histogram: HistogramSettings): CompareOverview {
  const rows: readonly OverviewRow[] = executor
    .select({
      attributes: products.attributes,
      packCount: products.packCount,
      selfPriceCents: comparisons.selfPriceCents,
      competitorEquivPriceCents: comparisons.competitorEquivPriceCents,
      gapBps: comparisons.gapBps,
      exclusionReason: comparisons.exclusionReason,
      position: comparisons.position,
    })
    .from(comparisons)
    .innerJoin(products, eq(products.id, comparisons.sourceProductId))
    .where(and(eq(comparisons.pipelineRunId, runId), eq(comparisons.competitorRetailerId, competitorRetailerId)))
    .all()
    .map((row) => ({
      size: sizeOf(row.attributes),
      packCount: row.packCount,
      selfPriceCents: row.selfPriceCents,
      competitorEquivPriceCents: row.competitorEquivPriceCents,
      gapBps: row.gapBps,
      isCounted: row.exclusionReason === null && row.position !== 'not_comparable',
    }))
  return {
    bySize: summarizeBySize(rows),
    histogram: gapHistogram(rows, histogram.widthBps, histogram.limitBps),
    counted: rows.filter((row) => row.isCounted && row.gapBps !== null).length,
  }
}

/** One product in the price spread: ours, or one the matching paired it with. */
export type SpreadEntry = Readonly<{
  productId: number
  title: string
  brand: string | null
  retailerName: string
  isOurs: boolean
  matchType: (typeof matches.$inferSelect)['matchType'] | null
  packCount: number | null
  priceCents: number
  /** The price for our pack size: per cell, times the cells in ours. */
  forOurPackCents: number
}>

export type PriceSpread = Readonly<{ ourPackCount: number; entries: readonly SpreadEntry[] }>

const ACCEPTED = ['auto_accepted', 'approved'] as const
const SPREAD_TYPES = ['exact', 'equivalent', 'comparable'] as const

/** The newest price a product had at a moment, from a reading that is in use. */
function priceAt(executor: Executor, productId: number, asOf: number): number | null {
  return (
    executor
      .select({ priceCents: priceObservations.priceCents })
      .from(priceObservations)
      .where(and(eq(priceObservations.productId, productId), eq(priceObservations.priceStatus, 'ok'), isNull(priceObservations.supersededAt), lte(priceObservations.observedAt, asOf)))
      .orderBy(desc(priceObservations.observedAt), desc(priceObservations.id))
      .limit(1)
      .get()?.priceCents ?? null
  )
}

/**
 * A product of ours beside every competitor product it was matched with,
 * each priced for our pack size, as the prices stood at a moment. Null when
 * the comparison is not one of the run's, or our product has no pack count
 * to scale by.
 */
export function loadPriceSpread(executor: Executor, runId: number, comparisonId: number, asOf: number): PriceSpread | null {
  const comparison = executor
    .select({ productId: comparisons.sourceProductId, competitorRetailerId: comparisons.competitorRetailerId, selfPriceCents: comparisons.selfPriceCents })
    .from(comparisons)
    .where(and(eq(comparisons.id, comparisonId), eq(comparisons.pipelineRunId, runId)))
    .get()
  if (comparison === undefined) return null
  const ours = executor
    .select({ product: products, retailerName: retailers.name })
    .from(products)
    .innerJoin(retailers, eq(retailers.id, products.retailerId))
    .where(eq(products.id, comparison.productId))
    .get()
  const ourPack = ours?.product.packCount ?? null
  if (ours === undefined || ourPack === null || ourPack <= 0) return null
  const ourPrice = comparison.selfPriceCents ?? priceAt(executor, ours.product.id, asOf)
  const theirs = executor
    .select({ product: products, retailerName: retailers.name, matchType: matches.matchType })
    .from(matches)
    .innerJoin(products, eq(products.id, matches.targetProductId))
    .innerJoin(retailers, eq(retailers.id, products.retailerId))
    .where(and(eq(matches.sourceProductId, ours.product.id), eq(products.retailerId, comparison.competitorRetailerId), inArray(matches.status, [...ACCEPTED]), inArray(matches.matchType, [...SPREAD_TYPES])))
    .all()
  const entries: readonly SpreadEntry[] = theirs.flatMap(({ product, retailerName, matchType }) => {
    const priceCents = priceAt(executor, product.id, asOf)
    const pack = product.packCount
    if (priceCents === null || pack === null || pack <= 0) return []
    return [{ productId: product.id, title: product.title, brand: product.brandNorm, retailerName, isOurs: false, matchType, packCount: pack, priceCents, forOurPackCents: Math.round((priceCents * ourPack) / pack) }]
  })
  const own: readonly SpreadEntry[] =
    ourPrice === null
      ? []
      : [{ productId: ours.product.id, title: ours.product.title, brand: ours.product.brandNorm, retailerName: ours.retailerName, isOurs: true, matchType: null, packCount: ourPack, priceCents: ourPrice, forOurPackCents: ourPrice }]
  return { ourPackCount: ourPack, entries: [...own, ...entries.toSorted((left, right) => left.forOurPackCents - right.forOurPackCents)] }
}
