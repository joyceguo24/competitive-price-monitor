import { sum } from '@/core/numbers/sum'
import type { PricedComparison } from '@/core/pricing/eligibility'
import { draftRecommendation, type RecommendationDraft } from '@/core/pricing/recommendation'
import type { ReasonCode } from '@/core/pricing/types'
import { type Db, writeTransaction } from '@/db/connection'
import { readJsonColumn, serializeJsonColumn } from '@/db/json-columns'
import { comparisonDetailsSchema, constraintsAppliedSchema, toStoredConstraints, type RunKpis, type StoredStrategyKpis } from '@/db/pricing-json'
import { findPricedProducts, type PricedProduct } from '@/db/queries/pricing-inputs'
import { createComparisonRepository, type Comparison } from '@/db/repositories/comparisons'
import { createPipelineRunRepository, type PipelineRun } from '@/db/repositories/pipeline-runs'
import { createProductCostRepository, type ProductCost } from '@/db/repositories/product-costs'
import { createRecommendationRepository, type NewRecommendation } from '@/db/repositories/recommendations'
import { createStrategyConfigRepository, type StrategyConfig } from '@/db/repositories/strategy-configs'
import type { Logger } from '@/lib/logger'
import type { StageContext, StageHandler, StageResult } from '../stage'
import { asOfRun, assertStillOurs, failed, retailersOf, unfinishedEarlierStep } from './run-scope'

/**
 * Turns the run's comparisons into recommendations (design doc 10): one row
 * for each of our priced products and each strategy, holds included, each
 * with every constraint that shaped it.
 *
 * A run in progress uses the strategies it was started with. Recommending
 * again on an ended run uses the strategies active now: that is what doing it
 * again is for. Every row names the strategy version it used.
 */

export type RecommendDeps = Readonly<{ db: Db; now: () => number; log: Logger }>

type ComparisonForPricing = PricedComparison & Readonly<{ id: number; selfPriceCents: number | null }>
type Drafted = Readonly<{ productId: number; comparisonId: number | null; draft: RecommendationDraft }>
type ByStrategy = Readonly<{ strategy: StrategyConfig; drafted: readonly Drafted[] }>


/** A comparison whose details cannot be read is treated as not comparable: its stock and outlier flags are unknown. */
function forPricing(row: Comparison): ComparisonForPricing {
  const details = row.details === null ? null : readJsonColumn(comparisonDetailsSchema, row.details)
  return {
    id: row.id,
    selfPriceCents: row.selfPriceCents,
    matchId: row.matchId,
    matchType: row.matchType,
    matchStatus: row.matchStatus,
    matchConfidence: row.matchConfidence,
    packRatioBps: row.packRatioBps,
    competitorEquivPriceCents: row.competitorEquivPriceCents,
    position: details === null ? 'not_comparable' : row.position,
    flags: details?.flags ?? [],
    isOutlierHeld: details?.outlier?.holds ?? false,
  }
}

/** The run's own strategies while it runs; once it has ended, the ones a new run would take now. */
function strategiesFor(deps: RecommendDeps, run: PipelineRun): readonly StrategyConfig[] {
  const repository = createStrategyConfigRepository(deps.db)
  return run.finishedAt === null ? repository.findByIds(run.config.strategy_config_ids) : repository.findActive()
}

function draftFor(strategy: StrategyConfig, products: readonly PricedProduct[], comparisons: ReadonlyMap<number, readonly ComparisonForPricing[]>, costs: ReadonlyMap<number, ProductCost>): readonly Drafted[] {
  return products.map((product) => {
    const rows = comparisons.get(product.id) ?? []
    const cost = costs.get(product.id)
    const { comparison, draft } = draftRecommendation({
      comparisons: rows,
      // Every competitor's row carries the same price of ours.
      currentPriceCents: rows[0]?.selfPriceCents ?? null,
      unitCostCents: cost?.unitCostCents ?? null,
      weeklyUnits: cost?.weeklyUnits ?? null,
      strategy: { type: strategy.strategyType, params: strategy.params },
    })
    return { productId: product.id, comparisonId: comparison?.id ?? null, draft }
  })
}

function toRow(run: PipelineRun, strategy: StrategyConfig, drafted: Drafted, createdAt: number): NewRecommendation {
  const { draft } = drafted
  return {
    pipelineRunId: run.id,
    comparisonId: drafted.comparisonId,
    productId: drafted.productId,
    strategyConfigId: strategy.id,
    currentPriceCents: draft.currentPriceCents,
    targetPriceCents: draft.targetPriceCents,
    recommendedPriceCents: draft.recommendedPriceCents,
    action: draft.action,
    reasonCode: draft.reasonCode,
    constraintsApplied: serializeJsonColumn(constraintsAppliedSchema, toStoredConstraints(draft), 'price_recommendations.constraints_applied'),
    unitCostCents: draft.unitCostCents,
    marginBeforeBps: draft.marginBeforeBps,
    marginAfterBps: draft.marginAfterBps,
    estWeeklyMarginDeltaCents: draft.estWeeklyMarginDeltaCents,
    createdAt,
  }
}

function strategyKpis({ strategy, drafted }: ByStrategy): StoredStrategyKpis {
  const drafts = drafted.map((item) => item.draft)
  const count = (test: (draft: RecommendationDraft) => boolean): number => drafts.filter(test).length
  const effects = drafts.map((draft) => draft.estWeeklyMarginDeltaCents ?? 0)
  const reasons = [...Map.groupBy(drafts, (draft) => draft.reasonCode)].map(([reason, group]): readonly [ReasonCode, number] => [reason, group.length])
  return {
    strategy_config_id: strategy.id,
    products: drafts.length,
    decrease: count((draft) => draft.action === 'decrease'),
    increase: count((draft) => draft.action === 'increase'),
    hold: count((draft) => draft.action === 'hold'),
    floor_corrections: count((draft) => draft.flags.includes('below_floor_now')),
    other_pack_moves: count((draft) => draft.action !== 'hold' && draft.flags.includes('other_pack_match')),
    reasons: Object.fromEntries(reasons),
    opportunity_cents: sum(effects),
    increase_cents: sum(effects.filter((effect) => effect > 0)),
    decrease_cents: sum(effects.filter((effect) => effect < 0)),
  }
}

type WriteOutcome = 'written' | 'decided'

function write(deps: RecommendDeps, context: StageContext, run: PipelineRun, all: readonly ByStrategy[], simulatedProducts: number): WriteOutcome {
  const now = deps.now()
  assertStillOurs(context)
  return writeTransaction(deps.db, (tx) => {
    const recommendations = createRecommendationRepository(tx)
    if (recommendations.countDecidedByRun(run.id) > 0) return 'decided'
    recommendations.deleteByRun(run.id)
    all.forEach(({ strategy, drafted }) => drafted.forEach((item) => recommendations.insert(toRow(run, strategy, item, now))))
    const runs = createPipelineRunRepository(tx)
    // The compare step wrote the figures; a run that never compared gets an empty set to hang the strategies on.
    // It still says how many of our products are made up: the pages mark every figure by that count.
    const base: RunKpis = runs.findKpis(run.id) ?? { schema_version: 1, computed_at: now, as_of: asOfRun(run, now), simulated_products: simulatedProducts, competitors: [], strategies: [] }
    runs.setKpis(run.id, { ...base, strategies: all.map(strategyKpis) })
    return 'written'
  })
}

export function createRecommendStage(deps: RecommendDeps): StageHandler {
  return async (context): Promise<StageResult> => {
    const run = createPipelineRunRepository(deps.db).findById(context.job.pipelineRunId)
    if (run === null) return failed('bad_job', 'The job names no run')
    const unfinished = unfinishedEarlierStep(deps.db, context.job)
    if (unfinished !== null) return unfinished
    const { self } = retailersOf(deps.db, run)
    const strategies = strategiesFor(deps, run)
    const products = self === null ? [] : findPricedProducts(deps.db, { selfRetailerId: self.id, categoryId: run.categoryId })
    const comparisons = createComparisonRepository(deps.db).findByRun(run.id)
    const byProduct = new Map([...Map.groupBy(comparisons, (row) => row.sourceProductId)].map(([productId, rows]) => [productId, rows.map(forPricing)]))
    const costs = new Map((self === null ? [] : createProductCostRepository(deps.db).findByRetailer(self.id)).map((cost) => [cost.productId, cost]))
    const all = strategies.map((strategy) => ({ strategy, drafted: draftFor(strategy, products, byProduct, costs) }))
    const simulatedProducts = products.filter((product) => product.isSimulated).length
    if (write(deps, context, run, all, simulatedProducts) === 'decided') {
      return failed('recommendations_decided', `Run ${run.id} has recommendations a person accepted or dismissed. Recommending again would discard them: start a new run instead`)
    }
    const drafts = all.flatMap(({ drafted }) => drafted.map((item) => item.draft))
    const count = (action: RecommendationDraft['action']): number => drafts.filter((draft) => draft.action === action).length
    const stats = {
      priced_products: products.length,
      simulated_products: simulatedProducts,
      strategies: strategies.length,
      comparisons: comparisons.length,
      recommendations: drafts.length,
      price_decreases: count('decrease'),
      price_increases: count('increase'),
      holds: count('hold'),
      floor_corrections: drafts.filter((draft) => draft.flags.includes('below_floor_now')).length,
    }
    deps.log.info('recommend_done', { run: run.id, strategy_ids: strategies.map((strategy) => strategy.id).join(','), ...stats })
    return { status: 'succeeded', stats }
  }
}
