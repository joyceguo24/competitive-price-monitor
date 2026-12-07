import { and, asc, eq, exists, gt, inArray, isNull, lt, lte, notExists, or } from 'drizzle-orm'
import { alias, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core'
import type { AcceptedMatch, ObservationView } from '@/core/compare/types'
import type { PerformanceTier } from '@/core/normalize/types'
import type { Executor } from '../connection'
import { productAttributesSchema, readJsonColumn } from '../json-columns'
import { matches, priceObservations, products, snapshots } from '../schema'
import { chunksOf, IDS_PER_QUERY } from './chunks'

/**
 * What the cost, compare and recommend steps read (design doc 9 to 11): our
 * products that are priced, the observations a run may use, and the accepted
 * matches at a competitor.
 */

/** Which of our products, and which observations, belong to a run. */
export type RunScope = Readonly<{
  selfRetailerId: number
  categoryId: number
  runId: number
  /** The moment the run's prices are judged against. */
  asOf: number
}>

/** One of our products that is compared and priced: in the run's category, in scope, still sold. */
export type PricedProduct = Readonly<{
  id: number
  externalId: string
  title: string
  packCount: number | null
  isSimulated: boolean
  performanceTier: PerformanceTier
}>

const ACCEPTED_STATUSES = ['auto_accepted', 'approved'] as const
const COMPARED_TYPES = ['exact', 'equivalent', 'comparable'] as const

const isPriced = (scope: Pick<RunScope, 'selfRetailerId' | 'categoryId'>) =>
  and(eq(products.retailerId, scope.selfRetailerId), eq(products.categoryId, scope.categoryId), eq(products.inScope, true), eq(products.status, 'active'))

const newerReading = alias(priceObservations, 'newer_reading')

type ReadingColumns = Readonly<{ pipelineRunId: AnySQLiteColumn; snapshotId: AnySQLiteColumn }>

/**
 * The run's own readings, and those of runs started before it whose source
 * (the response or the sheet) was in hand by the moment the run is judged at.
 * Comparing an older run again must not pick up prices collected after it.
 *
 * The moment is asked for as well as the run number because runs of two
 * categories can be under way at once: a lower number does not make a reading
 * older. It is the moment the source was captured, not the date on the
 * price: a sheet dates its prices at noon of their day, which can lie after
 * the moment a run of that morning is judged at.
 */
function isVisibleTo(executor: Executor, readings: ReadingColumns, scope: Pick<RunScope, 'runId' | 'asOf'>) {
  const sourceInHand = executor
    .select({ id: snapshots.id })
    .from(snapshots)
    .where(and(eq(snapshots.id, readings.snapshotId), lte(snapshots.capturedAt, scope.asOf)))
  return or(eq(readings.pipelineRunId, scope.runId), and(or(lt(readings.pipelineRunId, scope.runId), isNull(readings.pipelineRunId)), exists(sourceInHand)))
}

/**
 * The observations a run may use: those it can see, less each one whose
 * replacement it can see too.
 *
 * A reading is replaced in two ways, and the old row is stamped, never
 * removed: the same response is parsed again by a newer parser, or a sheet
 * gives another price for the same item and day. What follows depends on
 * whose the new reading is. When this run can see it (its own responses were
 * parsed again, or an earlier run's were), the new one stands in. When it is
 * a later run's, this run cannot see it and keeps the reading it had. So a
 * run never gets a reading together with the one that took its place, and is
 * never left without a price it had.
 *
 * Another day's price from the same sheet is not a replacement: one sheet
 * holds several days for an item, all read by one parser.
 */
function isUsableBy(executor: Executor, scope: Pick<RunScope, 'runId' | 'asOf'>) {
  const isNewerParse = and(eq(newerReading.snapshotId, priceObservations.snapshotId), gt(newerReading.extractorVersion, priceObservations.extractorVersion))
  const isSameDayAgain = and(eq(newerReading.observedAt, priceObservations.observedAt), eq(newerReading.pageKind, priceObservations.pageKind))
  const replacement = executor
    .select({ id: newerReading.id })
    .from(newerReading)
    .where(and(eq(newerReading.productId, priceObservations.productId), gt(newerReading.id, priceObservations.id), or(isNewerParse, isSameDayAgain), isVisibleTo(executor, newerReading, scope)))
  return and(isVisibleTo(executor, priceObservations, scope), or(isNull(priceObservations.supersededAt), notExists(replacement)))
}

type ObservationRow = typeof priceObservations.$inferSelect

const toView = (row: ObservationRow): ObservationView => ({
  id: row.id,
  pipelineRunId: row.pipelineRunId,
  observedAt: row.observedAt,
  pageKind: row.pageKind,
  priceCents: row.priceCents,
  regularPriceCents: row.regularPriceCents,
  isPromo: row.isPromo,
  priceStatus: row.priceStatus,
  availability: row.availability,
  storeId: row.storeId,
})

function byProduct(rows: readonly ObservationRow[]): ReadonlyMap<number, readonly ObservationView[]> {
  return new Map([...Map.groupBy(rows, (row) => row.productId)].map(([productId, group]) => [productId, group.map(toView)]))
}

export function findPricedProducts(executor: Executor, scope: Pick<RunScope, 'selfRetailerId' | 'categoryId'>): readonly PricedProduct[] {
  return executor
    .select()
    .from(products)
    .where(isPriced(scope))
    .orderBy(asc(products.id))
    .all()
    .map((row) => ({
      id: row.id,
      externalId: row.externalId,
      title: row.title,
      packCount: row.packCount,
      isSimulated: row.isSimulated,
      performanceTier: (row.attributes === null ? null : readJsonColumn(productAttributesSchema, row.attributes))?.performance_tier ?? 'unknown',
    }))
}

/** The usable observations of our priced products, by product. */
export function findSelfObservations(executor: Executor, scope: RunScope): ReadonlyMap<number, readonly ObservationView[]> {
  const rows = executor
    .select({ observation: priceObservations })
    .from(priceObservations)
    .innerJoin(products, eq(products.id, priceObservations.productId))
    .where(and(isPriced(scope), isUsableBy(executor, scope)))
    .orderBy(asc(priceObservations.id))
    .all()
  return byProduct(rows.map((row) => row.observation))
}

/**
 * The accepted matches of our priced products at one competitor, by our
 * product: accepted by the rules or by a person, not waiting for a second
 * look, and of a kind that can be compared. Each carries the usable
 * observations of the competitor's product.
 */
export function findAcceptedMatches(executor: Executor, scope: RunScope, competitorRetailerId: number): ReadonlyMap<number, readonly AcceptedMatch[]> {
  const target = alias(products, 'target')
  const pairs = executor
    .select({
      matchId: matches.id,
      sourceProductId: matches.sourceProductId,
      targetProductId: matches.targetProductId,
      matchType: matches.matchType,
      status: matches.status,
      confidence: matches.confidence,
      targetPackCount: target.packCount,
      targetStatus: target.status,
      targetSellerType: target.sellerType,
    })
    .from(matches)
    .innerJoin(products, eq(products.id, matches.sourceProductId))
    .innerJoin(target, eq(target.id, matches.targetProductId))
    .where(and(isPriced(scope), eq(target.retailerId, competitorRetailerId), inArray(matches.status, [...ACCEPTED_STATUSES]), inArray(matches.matchType, [...COMPARED_TYPES]), eq(matches.needsRecheck, false)))
    .orderBy(asc(matches.sourceProductId), asc(matches.targetProductId))
    .all()
  const targetIds = [...new Set(pairs.map((pair) => pair.targetProductId))]
  const observations = byProduct(
    chunksOf(targetIds, IDS_PER_QUERY).flatMap((ids) =>
      executor
        .select()
        .from(priceObservations)
        .where(and(inArray(priceObservations.productId, [...ids]), isUsableBy(executor, scope)))
        .orderBy(asc(priceObservations.id))
        .all(),
    ),
  )
  const toMatch = (pair: (typeof pairs)[number]): AcceptedMatch => ({
    matchId: pair.matchId,
    targetProductId: pair.targetProductId,
    // The query asks for these kinds and statuses only.
    matchType: pair.matchType as AcceptedMatch['matchType'],
    status: pair.status as AcceptedMatch['status'],
    confidence: pair.confidence,
    targetPackCount: pair.targetPackCount,
    isTargetActive: pair.targetStatus === 'active',
    isTargetThirdParty: pair.targetSellerType === 'third_party',
    observations: observations.get(pair.targetProductId) ?? [],
  })
  return new Map([...Map.groupBy(pairs, (pair) => pair.sourceProductId)].map(([sourceId, group]) => [sourceId, group.map(toMatch)]))
}
