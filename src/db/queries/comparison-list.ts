import { and, asc, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import type { Executor } from '../connection'
import { readJsonColumn } from '../json-columns'
import { comparisonDetailsSchema, type StoredComparisonDetails } from '../pricing-json'
import type { Comparison } from '../repositories/comparisons'
import { comparisons, matches, priceObservations, products, retailers, snapshots } from '../schema'
import { chunksOf, IDS_PER_QUERY } from './chunks'

/**
 * What the Compare page lists (design doc 13): each of our products of a run
 * with the match that stands for it, both prices, the competitor's price for
 * our pack size, the gap, and why a row is not counted.
 */

/**
 * `compared`: in the figures. `cheaper`, `parity`, `pricier`: those rows by
 * position. `shown_only`: a gap is shown but not counted (a similar product,
 * or pack sizes too far apart). `not_compared`: no gap at all.
 */
export const COMPARISON_VIEWS = ['all', 'compared', 'cheaper', 'parity', 'pricier', 'shown_only', 'not_compared'] as const
export type ComparisonView = (typeof COMPARISON_VIEWS)[number]

/** `gap_desc`: where we are dearest first. `gap_asc`: where we are cheapest first. */
export const COMPARISON_SORTS = ['gap_desc', 'gap_asc', 'title'] as const
export type ComparisonSort = (typeof COMPARISON_SORTS)[number]

/**
 * `sizes`: only our products of these normalized battery sizes; left out, every size.
 * `productIds`: only these products of ours, such as those one of a profile's groups holds; left out, all of them.
 */
export type ComparisonFilters = Readonly<{ runId: number; view: ComparisonView; sort: ComparisonSort; page: number; sizes?: readonly string[]; productIds?: readonly number[] }>

export type ComparedProduct = Readonly<{ id: number; title: string; externalId: string; url: string; packCount: number | null; isSimulated: boolean }>

/** One of the two price readings a comparison rests on. */
export type PriceReading = Readonly<{
  observationId: number
  observedAt: number
  /** True for a price typed in with a date and no time. */
  isDated: boolean
  storeId: string | null
  priceCents: number | null
  regularPriceCents: number | null
  isPromo: boolean
  availability: (typeof priceObservations.$inferSelect)['availability']
  /** The archived response the reading was parsed from: a request without its key, or a price sheet's file name. */
  source: string | null
}>

export type ComparisonRow = Readonly<{
  id: number
  runId: number
  product: ComparedProduct
  competitorName: string
  match: Readonly<{ id: number; type: Comparison['matchType']; status: Comparison['matchStatus']; confidence: number | null; packRatioBps: number | null }> | null
  target: ComparedProduct | null
  selfPriceCents: number | null
  competitorPriceCents: number | null
  competitorEquivPriceCents: number | null
  gapCents: number | null
  gapBps: number | null
  position: Comparison['position']
  /** Null for a row that counts in the figures. */
  exclusionReason: string | null
  /** Null when the stored details cannot be read. */
  details: StoredComparisonDetails | null
  ours: PriceReading | null
  theirs: PriceReading | null
}>

export type ComparisonList = Readonly<{
  counts: Readonly<Record<ComparisonView, number>>
  /** Rows of the chosen view; `rows` holds one page of them. */
  matching: number
  page: number
  pageCount: number
  rows: readonly ComparisonRow[]
}>

const SHOWN_ONLY_REASONS = ['comparable_only', 'pack_ratio_out_of_bounds']

const VIEW_CONDITIONS: Readonly<Record<ComparisonView, SQL | undefined>> = {
  all: undefined,
  compared: isNull(comparisons.exclusionReason),
  cheaper: and(isNull(comparisons.exclusionReason), eq(comparisons.position, 'cheaper')),
  parity: and(isNull(comparisons.exclusionReason), eq(comparisons.position, 'parity')),
  pricier: and(isNull(comparisons.exclusionReason), eq(comparisons.position, 'pricier')),
  shown_only: inArray(comparisons.exclusionReason, SHOWN_ONLY_REASONS),
  not_compared: eq(comparisons.position, 'not_comparable'),
}

/** Rows without a gap go last whichever way the gaps are ordered. */
const SORT_ORDER: Readonly<Record<ComparisonSort, readonly SQL[]>> = {
  gap_desc: [sql`${comparisons.gapBps} is null`, desc(comparisons.gapBps), asc(comparisons.id)],
  gap_asc: [sql`${comparisons.gapBps} is null`, asc(comparisons.gapBps), asc(comparisons.id)],
  title: [asc(products.title), asc(comparisons.id)],
}

const target = alias(products, 'target_product')
const selfReading = alias(priceObservations, 'self_reading')
const theirReading = alias(priceObservations, 'their_reading')
const selfSnapshot = alias(snapshots, 'self_snapshot')
const theirSnapshot = alias(snapshots, 'their_snapshot')

type JoinedRow = ReturnType<typeof selectJoined>[number]
type ProductRow = typeof products.$inferSelect
type ReadingRow = typeof priceObservations.$inferSelect

/** A comparison with the rows it points at, for the rows a condition picks. One page at a time: whole rows are read. */
function selectJoined(executor: Executor, condition: SQL | undefined, order: readonly SQL[], limit: number, offset: number) {
  return executor
    .select({
      comparison: comparisons,
      product: products,
      competitorName: retailers.name,
      competitorMode: retailers.acquireMode,
      target,
      ours: selfReading,
      oursSource: selfSnapshot.url,
      theirs: theirReading,
      theirsSource: theirSnapshot.url,
    })
    .from(comparisons)
    .innerJoin(products, eq(products.id, comparisons.sourceProductId))
    .innerJoin(retailers, eq(retailers.id, comparisons.competitorRetailerId))
    .leftJoin(selfReading, eq(selfReading.id, comparisons.selfObservationId))
    .leftJoin(theirReading, eq(theirReading.id, comparisons.competitorObservationId))
    .leftJoin(selfSnapshot, eq(selfSnapshot.id, selfReading.snapshotId))
    .leftJoin(theirSnapshot, eq(theirSnapshot.id, theirReading.snapshotId))
    // By the match, not by the reading: a matched product whose price could not be read is still named.
    .leftJoin(matches, eq(matches.id, comparisons.matchId))
    .leftJoin(target, eq(target.id, matches.targetProductId))
    .where(condition)
    .orderBy(...order)
    .limit(limit)
    .offset(offset)
    .all()
}

const toProduct = (row: ProductRow): ComparedProduct => ({ id: row.id, title: row.title, externalId: row.externalId, url: row.url, packCount: row.packCount, isSimulated: row.isSimulated })
const toReading = (row: ReadingRow, mode: string, source: string | null): PriceReading => ({
  observationId: row.id,
  observedAt: row.observedAt,
  isDated: mode === 'import',
  storeId: row.storeId,
  priceCents: row.priceCents,
  regularPriceCents: row.regularPriceCents,
  isPromo: row.isPromo,
  availability: row.availability,
  source,
})

function toRow(row: JoinedRow, selfMode: string): ComparisonRow {
  const { comparison } = row
  return {
    id: comparison.id,
    runId: comparison.pipelineRunId,
    product: toProduct(row.product),
    competitorName: row.competitorName,
    match:
      comparison.matchId === null
        ? null
        : { id: comparison.matchId, type: comparison.matchType, status: comparison.matchStatus, confidence: comparison.matchConfidence, packRatioBps: comparison.packRatioBps },
    target: row.target === null ? null : toProduct(row.target),
    selfPriceCents: comparison.selfPriceCents,
    competitorPriceCents: comparison.competitorPriceCents,
    competitorEquivPriceCents: comparison.competitorEquivPriceCents,
    gapCents: comparison.gapCents,
    gapBps: comparison.gapBps,
    position: comparison.position,
    exclusionReason: comparison.exclusionReason,
    details: comparison.details === null ? null : readJsonColumn(comparisonDetailsSchema, comparison.details),
    ours: row.ours === null ? null : toReading(row.ours, selfMode, row.oursSource),
    theirs: row.theirs === null ? null : toReading(row.theirs, row.competitorMode, row.theirsSource),
  }
}

/** How our own prices arrive: a hand-entered sheet carries dates, a data API carries moments. */
function selfModeOf(executor: Executor): string {
  return executor.select({ mode: retailers.acquireMode }).from(retailers).where(and(eq(retailers.role, 'self'), eq(retailers.isActive, true))).orderBy(asc(retailers.id)).get()?.mode ?? 'import'
}

/** Our product's normalized size, read from its attributes. Guarded: json_extract raises on text that is not JSON. */
const productSize = sql<string | null>`case when json_valid(${products.attributes}) then json_extract(${products.attributes}, '$.size.value') end`

type OurProducts = Pick<ComparisonFilters, 'sizes' | 'productIds'>

/** Which of our products a list keeps, by size and by id. An empty list of ids keeps none. */
const productCondition = ({ sizes, productIds }: OurProducts): SQL | undefined =>
  and(sizes === undefined ? undefined : inArray(productSize, [...sizes]), productIds === undefined ? undefined : inArray(comparisons.sourceProductId, [...productIds]))

function countsOf(executor: Executor, runId: number, ours: OurProducts): Readonly<Record<ComparisonView, number>> {
  const groups = executor
    .select({ position: comparisons.position, exclusionReason: comparisons.exclusionReason, count: sql<number>`count(*)` })
    .from(comparisons)
    .innerJoin(products, eq(products.id, comparisons.sourceProductId))
    .where(and(eq(comparisons.pipelineRunId, runId), productCondition(ours)))
    .groupBy(comparisons.position, comparisons.exclusionReason)
    .all()
  const total = (test: (group: (typeof groups)[number]) => boolean): number => groups.filter(test).reduce((sum, group) => sum + group.count, 0)
  const counted = (position: Comparison['position']) => total((group) => group.exclusionReason === null && group.position === position)
  return {
    all: total(() => true),
    compared: total((group) => group.exclusionReason === null),
    cheaper: counted('cheaper'),
    parity: counted('parity'),
    pricier: counted('pricier'),
    shown_only: total((group) => SHOWN_ONLY_REASONS.includes(group.exclusionReason ?? '')),
    not_compared: total((group) => group.position === 'not_comparable'),
  }
}

export function loadComparisonList(executor: Executor, filters: ComparisonFilters, pageSize: number): ComparisonList {
  const counts = countsOf(executor, filters.runId, filters)
  const matching = counts[filters.view]
  const pageCount = Math.max(1, Math.ceil(matching / pageSize))
  const page = Math.min(Math.max(1, filters.page), pageCount)
  const condition = and(eq(comparisons.pipelineRunId, filters.runId), VIEW_CONDITIONS[filters.view], productCondition(filters))
  const selfMode = selfModeOf(executor)
  const rows = selectJoined(executor, condition, SORT_ORDER[filters.sort], pageSize, (page - 1) * pageSize).map((row) => toRow(row, selfMode))
  return { counts, matching, page, pageCount, rows }
}

/** One comparison with everything it is shown with, or null when it does not exist. */
export function loadComparison(executor: Executor, comparisonId: number): ComparisonRow | null {
  const [row] = selectJoined(executor, eq(comparisons.id, comparisonId), [asc(comparisons.id)], 1, 0)
  return row === undefined ? null : toRow(row, selfModeOf(executor))
}

/** These comparisons, by id: for an export that joins them to other rows. */
export function loadComparisonsByIds(executor: Executor, ids: readonly number[]): ReadonlyMap<number, ComparisonRow> {
  const selfMode = selfModeOf(executor)
  const rows = chunksOf(ids, IDS_PER_QUERY).flatMap((chunk) => selectJoined(executor, inArray(comparisons.id, [...chunk]), [asc(comparisons.id)], IDS_PER_QUERY, 0))
  return new Map(rows.map((row) => [row.comparison.id, toRow(row, selfMode)]))
}
