import { compareProduct } from '@/core/compare/compare'
import { summarizeComparisons, type ComparisonKpis, type KpiRow } from '@/core/compare/kpis'
import type { CompareSettings, ComparisonDraft } from '@/core/compare/types'
import { sum } from '@/core/numbers/sum'
import { type Db, writeTransaction } from '@/db/connection'
import { serializeJsonColumn } from '@/db/json-columns'
import { comparisonDetailsSchema, toStoredCompetitorKpis, toStoredDetails, type RunKpis } from '@/db/pricing-json'
import { findAcceptedMatches, findPricedProducts, findSelfObservations, type PricedProduct, type RunScope } from '@/db/queries/pricing-inputs'
import { createComparisonRepository, type NewComparison } from '@/db/repositories/comparisons'
import { createPipelineRunRepository, type PipelineRun } from '@/db/repositories/pipeline-runs'
import { createProductCostRepository } from '@/db/repositories/product-costs'
import { createRecommendationRepository } from '@/db/repositories/recommendations'
import type { Retailer } from '@/db/repositories/retailers'
import type { Logger } from '@/lib/logger'
import type { StageContext, StageHandler, StageResult } from '../stage'
import { asOfRun, assertStillOurs, failed, retailersOf, unfinishedEarlierStep } from './run-scope'

/**
 * Compares each of our priced products with each competitor (design doc 9)
 * and writes the run's KPIs. Every product gets a row for every competitor;
 * one that cannot be compared says why.
 *
 * Running it again replaces the run's rows, and removes the run's
 * recommendations, which were derived from the old ones (design doc 12.3).
 * All of that happens in one transaction: a reader never sees half of it.
 */

export type CompareDeps = Readonly<{
  db: Db
  settings: Omit<CompareSettings, 'asOf' | 'selfStoreId' | 'competitorStoreId'>
  now: () => number
  log: Logger
}>

type Compared = Readonly<{ competitor: Retailer; drafts: readonly ComparisonDraft[]; kpis: ComparisonKpis }>
type Stats = Readonly<Record<string, number>>


function compareWith(deps: CompareDeps, scope: RunScope, self: Retailer, competitor: Retailer, priced: readonly PricedProduct[]): Compared {
  const shared = { ...deps.settings, asOf: scope.asOf, competitorStoreId: competitor.storeId }
  // A made-up product is read at the made-up sheet's own store, so it is not held to the store our real prices are
  // pinned to: with a store number set while the made-up sheet is in use, every price of ours would be left out.
  const settingsFor = (product: PricedProduct): CompareSettings => ({ ...shared, selfStoreId: product.isSimulated ? null : self.storeId })
  const ourObservations = findSelfObservations(deps.db, scope)
  const matches = findAcceptedMatches(deps.db, scope, competitor.id)
  const unitsOf = new Map(createProductCostRepository(deps.db).findByRetailer(self.id).map((cost) => [cost.productId, cost.weeklyUnits]))
  const drafts = priced.map((product) =>
    compareProduct({ productId: product.id, packCount: product.packCount, observations: ourObservations.get(product.id) ?? [] }, matches.get(product.id) ?? [], settingsFor(product)),
  )
  const rows: readonly KpiRow[] = drafts.map((draft) => ({
    position: draft.position,
    exclusionReason: draft.exclusionReason,
    matchType: draft.matchType,
    matchStatus: draft.matchStatus,
    selfPriceCents: draft.selfPriceCents,
    competitorEquivPriceCents: draft.competitorEquivPriceCents,
    weeklyUnits: unitsOf.get(draft.sourceProductId) ?? null,
    flags: draft.details.flags,
  }))
  return { competitor, drafts, kpis: summarizeComparisons(rows) }
}

const toRow = (run: PipelineRun, competitor: Retailer, draft: ComparisonDraft): NewComparison => {
  const { details, ...columns } = draft
  return { ...columns, pipelineRunId: run.id, competitorRetailerId: competitor.id, details: serializeJsonColumn(comparisonDetailsSchema, toStoredDetails(details), 'comparisons.details') }
}

/** What the run page shows for the step. Products are counted once; the rest is summed over the competitors. */
function statsOf(priced: readonly PricedProduct[], compared: readonly Compared[]): Stats {
  const over = (pick: (kpis: ComparisonKpis) => number): number => sum(compared.map(({ kpis }) => pick(kpis)))
  const shownOnly = (kpis: ComparisonKpis): number => (kpis.excluded.comparable_only ?? 0) + (kpis.excluded.pack_ratio_out_of_bounds ?? 0)
  const unmatched = (kpis: ComparisonKpis): number => kpis.excluded.no_match ?? 0
  return {
    priced_products: priced.length,
    // The run page marks every count below by this one.
    simulated_products: priced.filter((product) => product.isSimulated).length,
    competitors: compared.length,
    compared: over((kpis) => kpis.population.products),
    compared_same_item: over((kpis) => kpis.sameItem.products),
    shown_only: over(shownOnly),
    no_match: over(unmatched),
    not_comparable: over((kpis) => kpis.inScopeProducts - kpis.population.products - shownOnly(kpis) - unmatched(kpis)),
    cheaper: over((kpis) => kpis.population.cheaper),
    parity: over((kpis) => kpis.population.parity),
    pricier: over((kpis) => kpis.population.pricier),
    competitor_promotions: over((kpis) => kpis.flags.competitor_promo ?? 0),
    stock_unknown: over((kpis) => kpis.flags.competitor_stock_unknown ?? 0),
    price_outliers: over((kpis) => kpis.flags.price_outlier ?? 0),
  }
}

type WriteOutcome = 'written' | 'decided'

function write(deps: CompareDeps, context: StageContext, run: PipelineRun, compared: readonly Compared[], kpis: RunKpis): WriteOutcome {
  assertStillOurs(context)
  return writeTransaction(deps.db, (tx) => {
    const recommendations = createRecommendationRepository(tx)
    // A person's accept or dismiss would be thrown away with the row it sits on.
    if (recommendations.countDecidedByRun(run.id) > 0) return 'decided'
    // The recommendations point at the comparisons, so they go first.
    recommendations.deleteByRun(run.id)
    const comparisons = createComparisonRepository(tx)
    comparisons.deleteByRun(run.id)
    compared.forEach(({ competitor, drafts }) => drafts.forEach((draft) => comparisons.insert(toRow(run, competitor, draft))))
    createPipelineRunRepository(tx).setKpis(run.id, kpis)
    return 'written'
  })
}

export function createCompareStage(deps: CompareDeps): StageHandler {
  return async (context): Promise<StageResult> => {
    const run = createPipelineRunRepository(deps.db).findById(context.job.pipelineRunId)
    if (run === null) return failed('bad_job', 'The job names no run')
    const unfinished = unfinishedEarlierStep(deps.db, context.job)
    if (unfinished !== null) return unfinished
    const { self, competitors } = retailersOf(deps.db, run)
    const computedAt = deps.now()
    const asOf = asOfRun(run, computedAt)
    const scope = self === null ? null : { selfRetailerId: self.id, categoryId: run.categoryId, runId: run.id, asOf }
    const priced = scope === null ? [] : findPricedProducts(deps.db, scope)
    // With no competitor in the run there is nothing to compare with: the figures are written empty, which is not a failure.
    const compared = self === null || scope === null ? [] : competitors.map((competitor) => compareWith(deps, scope, self, competitor, priced))
    const kpis: RunKpis = {
      schema_version: 1,
      computed_at: computedAt,
      as_of: asOf,
      simulated_products: priced.filter((product) => product.isSimulated).length,
      competitors: compared.map(({ competitor, kpis: figures }) => toStoredCompetitorKpis(competitor.id, figures)),
      // The recommend step adds these; the ones on file were derived from the rows being replaced.
      strategies: [],
    }
    if (write(deps, context, run, compared, kpis) === 'decided') {
      return failed('recommendations_decided', `Run ${run.id} has recommendations a person accepted or dismissed. Comparing it again would discard them: start a new run instead`)
    }
    const stats = statsOf(priced, compared)
    deps.log.info('compare_done', { run: run.id, as_of: asOf, ...stats })
    return { status: 'succeeded', stats }
  }
}
