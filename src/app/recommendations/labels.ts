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
  no_current_price: 'We have no usable price',
  no_cost: 'No cost on file, so the margin floor cannot be checked',
  within_dead_band: 'Already close enough to the target',
  at_margin_floor: 'Held by the margin floor',
  increase_not_allowed: 'A raise is not allowed under this strategy',
  change_limit_too_small: 'The largest change allowed in one run is too small to be worth making',
}

/** Why a row moves or holds. A reason this code does not know is shown as stored. */
export const reasonText = (code: string): string => (REASON_LABELS as Readonly<Record<string, string>>)[code] ?? code.replaceAll('_', ' ')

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
