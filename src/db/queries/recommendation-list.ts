import { and, asc, eq, ne, sql, type SQL } from 'drizzle-orm'
import { strategyParamsSchema, type StrategyParams } from '@/core/pricing/strategy-params'
import type { Executor } from '../connection'
import { readJsonColumn } from '../json-columns'
import { constraintsAppliedSchema, type StoredConstraints } from '../pricing-json'
import type { Recommendation } from '../repositories/recommendations'
import { comparisons, priceRecommendations, productCosts, products, strategyConfigs } from '../schema'
import { loadComparison, loadComparisonsByIds, type ComparedProduct, type ComparisonRow } from './comparison-list'

/**
 * What the Recommendations page lists (design doc 13): one row for each of
 * our products under a strategy, and for one row everything it was derived
 * from: the two price readings, the match, the cost and the strategy.
 */

/** `changes`: every row that is not a hold. */
export const RECOMMENDATION_VIEWS = ['changes', 'decrease', 'increase', 'hold', 'all'] as const
export type RecommendationView = (typeof RECOMMENDATION_VIEWS)[number]

/** `effect`: the largest weekly effect first. `change`: the largest price change first. `margin`: the thinnest margin after the change first. */
export const RECOMMENDATION_SORTS = ['effect', 'change', 'margin', 'title'] as const
export type RecommendationSort = (typeof RECOMMENDATION_SORTS)[number]

export type RecommendationFilters = Readonly<{ runId: number; strategyConfigId: number; view: RecommendationView; sort: RecommendationSort; page: number }>

export type RecommendationRow = Readonly<{
  id: number
  runId: number
  strategyConfigId: number
  comparisonId: number | null
  product: ComparedProduct
  currentPriceCents: number | null
  /** The competitor's price for our pack size, from the comparison of the run. */
  competitorEquivPriceCents: number | null
  /** The kind of match that comparison rests on, as it stood when the run compared. Null without a match. */
  matchType: (typeof comparisons.$inferSelect)['matchType']
  /** The strategy's price before any constraint. */
  targetPriceCents: number | null
  recommendedPriceCents: number | null
  action: Recommendation['action']
  reasonCode: string
  status: Recommendation['status']
  /** Simulated, as every cost is. */
  unitCostCents: number | null
  marginBeforeBps: number | null
  marginAfterBps: number | null
  estWeeklyMarginDeltaCents: number | null
  /** Null when the stored constraints cannot be read. */
  constraints: StoredConstraints | null
}>

export type RecommendationList = Readonly<{
  counts: Readonly<Record<RecommendationView, number>>
  /** Rows of the chosen view; `rows` holds one page of them. */
  matching: number
  page: number
  pageCount: number
  rows: readonly RecommendationRow[]
}>

export type CostOnFile = Readonly<{ unitCostCents: number; weeklyUnits: number; basisPriceCents: number; seed: number; generatedAt: number }>

export type RecommendationDetail = Readonly<{
  recommendation: RecommendationRow
  /** The strategy version the row was made with. Its settings are null when they cannot be read. */
  strategy: Readonly<{ id: number; name: string; strategyType: (typeof strategyConfigs.$inferSelect)['strategyType']; isActive: boolean; params: StrategyParams | null }>
  /** The comparison the recommendation rests on, with both readings and the match. */
  comparison: ComparisonRow | null
  /** The product's cost row as it is now, which a later edit of the cost file may have changed. */
  cost: CostOnFile | null
}>

export type RecommendationExport = Readonly<{
  rows: readonly Readonly<{ recommendation: RecommendationRow; comparison: ComparisonRow | null; weeklyUnits: number | null }>[]
  /** True when the run holds more rows than the limit. */
  isCutShort: boolean
}>

const VIEW_CONDITIONS: Readonly<Record<RecommendationView, SQL | undefined>> = {
  changes: ne(priceRecommendations.action, 'hold'),
  decrease: eq(priceRecommendations.action, 'decrease'),
  increase: eq(priceRecommendations.action, 'increase'),
  hold: eq(priceRecommendations.action, 'hold'),
  all: undefined,
}

const change = sql`${priceRecommendations.recommendedPriceCents} - ${priceRecommendations.currentPriceCents}`

/** Rows without the sorted value go last. */
const SORT_ORDER: Readonly<Record<RecommendationSort, readonly SQL[]>> = {
  effect: [sql`${priceRecommendations.estWeeklyMarginDeltaCents} is null`, sql`abs(${priceRecommendations.estWeeklyMarginDeltaCents}) desc`, asc(priceRecommendations.id)],
  change: [sql`${change} is null`, sql`abs(${change}) desc`, asc(priceRecommendations.id)],
  margin: [sql`${priceRecommendations.marginAfterBps} is null`, asc(priceRecommendations.marginAfterBps), asc(priceRecommendations.id)],
  title: [asc(products.title), asc(priceRecommendations.id)],
}

type JoinedRow = ReturnType<typeof selectJoined>[number]

function selectJoined(executor: Executor, condition: SQL | undefined, order: readonly SQL[], limit: number, offset: number) {
  return executor
    .select({ recommendation: priceRecommendations, product: products, competitorEquivPriceCents: comparisons.competitorEquivPriceCents, matchType: comparisons.matchType, weeklyUnits: productCosts.weeklyUnits })
    .from(priceRecommendations)
    .innerJoin(products, eq(products.id, priceRecommendations.productId))
    .leftJoin(comparisons, eq(comparisons.id, priceRecommendations.comparisonId))
    .leftJoin(productCosts, eq(productCosts.productId, priceRecommendations.productId))
    .where(condition)
    .orderBy(...order)
    .limit(limit)
    .offset(offset)
    .all()
}

function toRow({ recommendation, product, competitorEquivPriceCents, matchType }: JoinedRow): RecommendationRow {
  return {
    id: recommendation.id,
    runId: recommendation.pipelineRunId,
    strategyConfigId: recommendation.strategyConfigId,
    comparisonId: recommendation.comparisonId,
    product: { id: product.id, title: product.title, externalId: product.externalId, url: product.url, packCount: product.packCount, isSimulated: product.isSimulated },
    currentPriceCents: recommendation.currentPriceCents,
    competitorEquivPriceCents,
    matchType,
    targetPriceCents: recommendation.targetPriceCents,
    recommendedPriceCents: recommendation.recommendedPriceCents,
    action: recommendation.action,
    reasonCode: recommendation.reasonCode,
    status: recommendation.status,
    unitCostCents: recommendation.unitCostCents,
    marginBeforeBps: recommendation.marginBeforeBps,
    marginAfterBps: recommendation.marginAfterBps,
    estWeeklyMarginDeltaCents: recommendation.estWeeklyMarginDeltaCents,
    constraints: readJsonColumn(constraintsAppliedSchema, recommendation.constraintsApplied),
  }
}

const ofStrategy = (runId: number, strategyConfigId: number): SQL | undefined =>
  and(eq(priceRecommendations.pipelineRunId, runId), eq(priceRecommendations.strategyConfigId, strategyConfigId))

function countsOf(executor: Executor, runId: number, strategyConfigId: number): Readonly<Record<RecommendationView, number>> {
  const groups = executor
    .select({ action: priceRecommendations.action, count: sql<number>`count(*)` })
    .from(priceRecommendations)
    .where(ofStrategy(runId, strategyConfigId))
    .groupBy(priceRecommendations.action)
    .all()
  const of = (action: Recommendation['action']): number => groups.find((group) => group.action === action)?.count ?? 0
  return { changes: of('decrease') + of('increase'), decrease: of('decrease'), increase: of('increase'), hold: of('hold'), all: of('decrease') + of('increase') + of('hold') }
}

export function loadRecommendationList(executor: Executor, filters: RecommendationFilters, pageSize: number): RecommendationList {
  const counts = countsOf(executor, filters.runId, filters.strategyConfigId)
  const matching = counts[filters.view]
  const pageCount = Math.max(1, Math.ceil(matching / pageSize))
  const page = Math.min(Math.max(1, filters.page), pageCount)
  const condition = and(ofStrategy(filters.runId, filters.strategyConfigId), VIEW_CONDITIONS[filters.view])
  return { counts, matching, page, pageCount, rows: selectJoined(executor, condition, SORT_ORDER[filters.sort], pageSize, (page - 1) * pageSize).map(toRow) }
}

/** One recommendation with everything it was derived from, or null when it does not exist. */
export function loadRecommendationDetail(executor: Executor, recommendationId: number): RecommendationDetail | null {
  const [row] = selectJoined(executor, eq(priceRecommendations.id, recommendationId), [asc(priceRecommendations.id)], 1, 0)
  if (row === undefined) return null
  const recommendation = toRow(row)
  const strategy = executor.select().from(strategyConfigs).where(eq(strategyConfigs.id, recommendation.strategyConfigId)).get()
  if (strategy === undefined) return null
  const cost = executor.select().from(productCosts).where(eq(productCosts.productId, recommendation.product.id)).get()
  return {
    recommendation,
    strategy: { id: strategy.id, name: strategy.name, strategyType: strategy.strategyType, isActive: strategy.isActive, params: readJsonColumn(strategyParamsSchema, strategy.params) },
    comparison: recommendation.comparisonId === null ? null : loadComparison(executor, recommendation.comparisonId),
    cost: cost === undefined ? null : { unitCostCents: cost.unitCostCents, weeklyUnits: cost.weeklyUnits, basisPriceCents: cost.basisPriceCents, seed: cost.seed, generatedAt: cost.generatedAt },
  }
}

/** Every recommendation of a run under a strategy, in the order of our products, each with the comparison it rests on. */
export function loadRecommendationExport(executor: Executor, runId: number, strategyConfigId: number, maxRows: number): RecommendationExport {
  const joined = selectJoined(executor, ofStrategy(runId, strategyConfigId), SORT_ORDER.title, maxRows + 1, 0)
  const kept = joined.slice(0, maxRows)
  const comparisonOf = loadComparisonsByIds(executor, kept.flatMap((row) => row.recommendation.comparisonId ?? []))
  return {
    rows: kept.map((row) => {
      const recommendation = toRow(row)
      return { recommendation, comparison: recommendation.comparisonId === null ? null : (comparisonOf.get(recommendation.comparisonId) ?? null), weeklyUnits: row.weeklyUnits }
    }),
    isCutShort: joined.length > maxRows,
  }
}
