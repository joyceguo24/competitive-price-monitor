import type { AdvisoryFlag } from '@/core/pricing/eligibility'
import type { EngineFlag, ReasonCode, StepCode, StrategyType } from '@/core/pricing/types'
import type { RecommendationRow, RecommendationSort, RecommendationView } from '@/db/queries/recommendation-list'

export const VIEW_LABELS: Readonly<Record<RecommendationView, string>> = {
  changes: 'Changes',
  decrease: 'Cuts',
  increase: 'Raises',
  hold: 'Holds',
  all: 'All',
}

export const SORT_LABELS: Readonly<Record<RecommendationSort, string>> = {
  effect: 'largest weekly effect first',
  change: 'largest price change first',
  margin: 'thinnest margin after the change first',
  title: 'by product name',
}

export const ACTION_LABELS: Readonly<Record<RecommendationRow['action'], string>> = { decrease: 'Cut', increase: 'Raise', hold: 'Hold' }

export const STATUS_LABELS: Readonly<Record<RecommendationRow['status'], string>> = { proposed: 'Proposed', accepted: 'Accepted', dismissed: 'Dismissed' }

export const STRATEGY_TYPE_LABELS: Readonly<Record<StrategyType, string>> = {
  match: 'Match the competitor’s price',
  beat_pct: 'Beat the competitor’s price by a percentage',
  beat_abs: 'Beat the competitor’s price by an amount',
}

const REASON_LABELS: Readonly<Record<ReasonCode, string>> = {
  match_competitor: 'Matches the competitor',
  beat_competitor: 'Beats the competitor',
  floor_correction: 'Below the margin floor: raised to it',
  no_comparison: 'Not compared in this run',
  no_match: 'No accepted match at the competitor',
  not_comparable: 'The two prices could not be compared',
  match_type_not_allowed: 'The match is of a kind this strategy does not act on',
  low_confidence: 'The match is not sure enough to act on',
  pack_ratio_out_of_bounds: 'Pack sizes too far apart',
  competitor_out_of_stock: 'The competitor is out of stock',
  competitor_price_outlier: 'The competitor’s price stands apart from its other pack sizes',
  competitor_price_in_doubt: 'The competitor’s price is in doubt: it stands apart from another pack size, and its stock is not shown',
  no_current_price: 'We have no usable price',
  no_cost: 'No cost on file, so the margin floor cannot be checked',
  within_dead_band: 'Already close enough to the target',
  at_margin_floor: 'Held by the margin floor',
  increase_not_allowed: 'A raise is not allowed under this strategy',
  change_limit_too_small: 'The largest change allowed in one run is too small to be worth making',
}

/** The label of a stored value. Only a label of the table itself: `constructor` is a stored value like any other, not a label. */
const labelOf = (labels: Readonly<Record<string, string>>, stored: string): string | undefined => (Object.hasOwn(labels, stored) ? labels[stored] : undefined)

/** What a match the strategy does not act on is, where saying so helps: the reason alone does not name the kind. */
const NOT_ACTED_ON: Readonly<Record<string, string>> = {
  equivalent: 'Matched only in another pack size, which this strategy does not act on',
  comparable: 'Matched only with a comparable product of another brand, which this strategy does not act on',
}

/**
 * Why a row moves or holds. A reason this code does not know is shown as
 * stored. `matchType` is the kind of match the row's comparison rests on,
 * when the caller has it.
 */
export function reasonText(code: string, matchType: string | null = null): string {
  const notActedOn = code === 'match_type_not_allowed' && matchType !== null ? labelOf(NOT_ACTED_ON, matchType) : undefined
  return notActedOn ?? labelOf(REASON_LABELS, code) ?? code.replaceAll('_', ' ')
}

export const STEP_LABELS: Readonly<Record<StepCode, string>> = {
  margin_floor: 'Margin floor',
  max_change: 'Largest change allowed in one run',
  no_increase: 'No raise allowed',
  price_ending: 'Price ending',
}

export const FLAG_LABELS: Readonly<Record<EngineFlag | AdvisoryFlag, string>> = {
  below_floor_now: 'Priced below its margin floor now',
  ending_skipped: 'No allowed price ending was near enough to take',
  other_pack_match: 'Rests on another pack size of the product',
  similar_product_match: 'Rests on a similar product of another brand',
  competitor_promo: 'The competitor’s price is a promotion',
  competitor_stock_unknown: 'The competitor’s stock is not shown',
  price_outlier: 'The competitor’s price stands apart from its other pack sizes',
  self_promo: 'Our price is a promotion',
}
