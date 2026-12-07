import type { ComparisonKpis, PopulationKpis } from '@/core/compare/kpis'
import { COMPARISON_FLAGS, EXCLUSION_REASONS, type ComparisonDetails } from '@/core/compare/types'
import { AVAILABILITIES } from '@/core/prices/price-fact'
import { ADVISORY_FLAGS } from '@/core/pricing/eligibility'
import type { RecommendationDraft } from '@/core/pricing/recommendation'
import { ENGINE_FLAGS, REASON_CODES, STEP_CODES } from '@/core/pricing/types'
import { z } from 'zod'

/**
 * The JSON columns the compare and recommend steps write: what they hold, and
 * how the values the pure code works with are stored. Like every JSON column
 * they carry a `schema_version` and pass a zod schema on every read and write.
 */

const count = z.number().int().nonnegative()
const cents = z.number().int().positive()
const rate = z.number().int().nonnegative().nullable()

/** `comparisons.details`: what a reader should know about a comparison beyond its numbers. */
export const comparisonDetailsSchema = z.strictObject({
  schema_version: z.literal(1),
  flags: z.array(z.enum(COMPARISON_FLAGS)),
  competitor_availability: z.enum(AVAILABILITIES).nullable(),
  /** The competitor's regular price while the compared price is a promotion. */
  competitor_regular_price_cents: cents.nullable(),
  outlier: z
    .strictObject({
      direction: z.enum(['above', 'below']),
      siblings: z.number().int().positive(),
      holds: z.boolean(),
      nearest_price_cents: cents,
      nearest_pack_count: z.number().int().positive(),
    })
    .nullable(),
  accepted_matches: count,
})
export type StoredComparisonDetails = z.infer<typeof comparisonDetailsSchema>

export const toStoredDetails = (details: ComparisonDetails): StoredComparisonDetails => ({
  schema_version: 1,
  flags: [...details.flags],
  competitor_availability: details.competitorAvailability,
  competitor_regular_price_cents: details.competitorRegularPriceCents,
  outlier:
    details.outlier === null
      ? null
      : {
          direction: details.outlier.direction,
          siblings: details.outlier.siblings,
          holds: details.outlier.holds,
          nearest_price_cents: details.outlier.nearestPriceCents,
          nearest_pack_count: details.outlier.nearestPackCount,
        },
  accepted_matches: details.acceptedMatches,
})

/** `price_recommendations.constraints_applied`: every constraint that changed the number, in the order applied, and the notes. */
export const constraintsAppliedSchema = z.strictObject({
  schema_version: z.literal(1),
  steps: z.array(z.strictObject({ code: z.enum(STEP_CODES), before_cents: cents, after_cents: cents })),
  flags: z.array(z.enum([...ENGINE_FLAGS, ...ADVISORY_FLAGS])),
  /** The lowest price the margin floor allows. Null without a cost row. */
  floor_price_cents: cents.nullable(),
})
export type StoredConstraints = z.infer<typeof constraintsAppliedSchema>

export const toStoredConstraints = (draft: Pick<RecommendationDraft, 'steps' | 'flags' | 'floorPriceCents'>): StoredConstraints => ({
  schema_version: 1,
  steps: draft.steps.map((step) => ({ code: step.code, before_cents: step.beforeCents, after_cents: step.afterCents })),
  flags: [...draft.flags],
  floor_price_cents: draft.floorPriceCents,
})

const populationSchema = z.strictObject({
  products: count,
  cheaper: count,
  parity: count,
  pricier: count,
  win_rate_bps: rate,
  parity_rate_bps: rate,
  /** 10,000 is parity; below it we are cheaper. */
  price_index_bps: rate,
  weighted_price_index_bps: rate,
  weighted_products: count,
})

const toStoredPopulation = (kpis: PopulationKpis): z.infer<typeof populationSchema> => ({
  products: kpis.products,
  cheaper: kpis.cheaper,
  parity: kpis.parity,
  pricier: kpis.pricier,
  win_rate_bps: kpis.winRateBps,
  parity_rate_bps: kpis.parityRateBps,
  price_index_bps: kpis.priceIndexBps,
  weighted_price_index_bps: kpis.weightedPriceIndexBps,
  weighted_products: kpis.weightedProducts,
})

const competitorKpisSchema = z.strictObject({
  retailer_id: z.number().int().positive(),
  in_scope_products: count,
  /** Same item or another pack size, both prices usable, packs within bounds. */
  population: populationSchema,
  /** The same-item matches of the population alone. */
  same_item: populationSchema,
  coverage_bps: rate,
  with_comparable: count,
  coverage_with_comparable_bps: rate,
  match_types: z.strictObject({ exact: count, equivalent: count, comparable: count, none: count }),
  match_statuses: z.strictObject({ auto_accepted: count, approved: count }),
  excluded: z.partialRecord(z.enum(EXCLUSION_REASONS), count),
  flags: z.partialRecord(z.enum(COMPARISON_FLAGS), count),
})
export type StoredCompetitorKpis = z.infer<typeof competitorKpisSchema>

export const toStoredCompetitorKpis = (retailerId: number, kpis: ComparisonKpis): StoredCompetitorKpis => ({
  retailer_id: retailerId,
  in_scope_products: kpis.inScopeProducts,
  population: toStoredPopulation(kpis.population),
  same_item: toStoredPopulation(kpis.sameItem),
  coverage_bps: kpis.coverageBps,
  with_comparable: kpis.withComparable,
  coverage_with_comparable_bps: kpis.coverageWithComparableBps,
  match_types: { ...kpis.matchTypes },
  match_statuses: { ...kpis.matchStatuses },
  excluded: { ...kpis.excluded },
  flags: { ...kpis.flags },
})

const strategyKpisSchema = z.strictObject({
  strategy_config_id: z.number().int().positive(),
  products: count,
  decrease: count,
  increase: count,
  hold: count,
  /** Prices below their margin floor that the run raises. */
  floor_corrections: count,
  /** Recommendations resting on a match of another pack size. */
  other_pack_moves: count,
  reasons: z.partialRecord(z.enum(REASON_CODES), count),
  /** Sum of (recommended - current) x simulated weekly units over every recommendation. */
  opportunity_cents: z.number().int(),
  increase_cents: z.number().int().nonnegative(),
  decrease_cents: z.number().int().nonpositive(),
})
export type StoredStrategyKpis = z.infer<typeof strategyKpisSchema>

/**
 * `pipeline_runs.kpis`: the compare step writes the competitors, the
 * recommend step adds the strategies. `as_of` is the moment the prices were
 * judged fresh against; `computed_at` is when the figures were worked out,
 * which is later when an ended run is compared again.
 */
export const runKpisSchema = z.strictObject({
  schema_version: z.literal(1),
  computed_at: z.number().int().nonnegative(),
  as_of: z.number().int().nonnegative(),
  /** Our products in the comparison whose prices are made up. Every figure is illustrative while this is above zero. */
  simulated_products: count,
  competitors: z.array(competitorKpisSchema),
  strategies: z.array(strategyKpisSchema),
})
export type RunKpis = z.infer<typeof runKpisSchema>
