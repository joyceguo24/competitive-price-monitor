import { effectiveConfidence } from '../compare/primary-match'
import type { ComparisonFlag, ComparisonPosition } from '../compare/types'
import type { StrategyParams } from './strategy-params'
import type { IneligibleReason } from './types'

/**
 * Whether a comparison may move a price under a strategy (design doc 10.1).
 * The rules are checked in a fixed order and the first that fails is the
 * reason for the hold.
 *
 * A promotion at the competitor, unknown stock and a suspected outlier do
 * not stop a price: they are passed on as notes for whoever reads the
 * recommendation. Unknown stock and a suspected outlier together are two
 * doubts about one price, and a strategy may hold on them.
 */

/** What a reader should know about the comparison a recommendation rests on. */
export const ADVISORY_FLAGS = ['other_pack_match', 'similar_product_match', 'competitor_promo', 'competitor_stock_unknown', 'price_outlier', 'self_promo'] as const
export type AdvisoryFlag = (typeof ADVISORY_FLAGS)[number]

/** A comparison row, as far as pricing needs it. */
export type PricedComparison = Readonly<{
  matchId: number | null
  matchType: string | null
  matchStatus: string | null
  matchConfidence: number | null
  packRatioBps: number | null
  competitorEquivPriceCents: number | null
  position: ComparisonPosition
  flags: readonly ComparisonFlag[]
  /** The outlier check found enough nearby pack sizes that agree: the price may not move ours. */
  isOutlierHeld: boolean
}>

export type Eligibility = Readonly<{
  /** The competitor's price for our pack size. Null when the comparison may not move the price. */
  competitorEquivCents: number | null
  ineligibleReason: IneligibleReason | null
  flags: readonly AdvisoryFlag[]
}>

const MATCH_TYPE_FLAG: Readonly<Record<string, AdvisoryFlag>> = { equivalent: 'other_pack_match', comparable: 'similar_product_match' }
const PASSED_ON: readonly AdvisoryFlag[] = ['competitor_promo', 'competitor_stock_unknown', 'price_outlier']
/** One nearby pack size cannot say which of two prices is the odd one, and a listing whose stock is not shown may not be on sale at all. */
const DOUBTS: readonly ComparisonFlag[] = ['price_outlier', 'competitor_stock_unknown']

function ineligibleReasonOf(comparison: PricedComparison, params: StrategyParams): IneligibleReason | null {
  if (comparison.matchId === null) return 'no_match'
  if (comparison.position === 'not_comparable' || comparison.competitorEquivPriceCents === null) return 'not_comparable'
  if (!(params.eligible_match_types as readonly (string | null)[]).includes(comparison.matchType)) return 'match_type_not_allowed'
  if (effectiveConfidence(comparison.matchStatus, comparison.matchConfidence) < params.min_confidence) return 'low_confidence'
  const ratio = comparison.packRatioBps
  if (ratio === null || ratio < params.pack_ratio_bps.min || ratio > params.pack_ratio_bps.max) return 'pack_ratio_out_of_bounds'
  if (comparison.flags.includes('competitor_out_of_stock')) return 'competitor_out_of_stock'
  if (comparison.isOutlierHeld) return 'competitor_price_outlier'
  return params.hold_price_in_doubt && DOUBTS.every((doubt) => comparison.flags.includes(doubt)) ? 'competitor_price_in_doubt' : null
}

export function judgeEligibility(comparison: PricedComparison | null, params: StrategyParams): Eligibility {
  if (comparison === null) return { competitorEquivCents: null, ineligibleReason: 'no_comparison', flags: [] }
  const ownFlags: readonly AdvisoryFlag[] = comparison.flags.includes('self_promo') ? ['self_promo'] : []
  const ineligibleReason = ineligibleReasonOf(comparison, params)
  if (ineligibleReason !== null) return { competitorEquivCents: null, ineligibleReason, flags: ownFlags }
  const typeFlag = MATCH_TYPE_FLAG[comparison.matchType ?? '']
  const raised = new Set<AdvisoryFlag>([...(typeFlag === undefined ? [] : [typeFlag]), ...PASSED_ON.filter((flag) => (comparison.flags as readonly string[]).includes(flag)), ...ownFlags])
  return { competitorEquivCents: comparison.competitorEquivPriceCents, ineligibleReason: null, flags: ADVISORY_FLAGS.filter((flag) => raised.has(flag)) }
}
