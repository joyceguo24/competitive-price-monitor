import type { StrategyParams } from './strategy-params'

/** The vocabulary of a price recommendation (design doc 10). The schema, the stored JSON and the pages share it. */

export const STRATEGY_TYPES = ['match', 'beat_pct', 'beat_abs'] as const
export type StrategyType = (typeof STRATEGY_TYPES)[number]

export const RECOMMENDATION_ACTIONS = ['decrease', 'increase', 'hold'] as const
export type RecommendationAction = (typeof RECOMMENDATION_ACTIONS)[number]

/** Why no comparison may move a price. Decided before the engine runs, from the comparison row. */
export const INELIGIBLE_REASONS = [
  /** The compare step wrote no row for the product. */
  'no_comparison',
  /** No accepted match at the competitor. */
  'no_match',
  /** A match exists, but the two prices could not be compared. The comparison row says why. */
  'not_comparable',
  'match_type_not_allowed',
  'low_confidence',
  'pack_ratio_out_of_bounds',
  'competitor_out_of_stock',
  /** The competitor's price is far out of line with its own nearby pack sizes of the same product. */
  'competitor_price_outlier',
  /** Two doubts about one competitor price: it is out of line with one nearby pack size, and its stock is not shown. Only under a strategy that holds on them. */
  'competitor_price_in_doubt',
] as const
export type IneligibleReason = (typeof INELIGIBLE_REASONS)[number]

export const MOVE_REASONS = ['match_competitor', 'beat_competitor', 'floor_correction'] as const
export type MoveReason = (typeof MOVE_REASONS)[number]

export const HOLD_REASONS = [
  ...INELIGIBLE_REASONS,
  'no_current_price',
  'no_cost',
  /** The price is already within the dead-band of where the strategy would put it. */
  'within_dead_band',
  /** The strategy asks for less than the margin floor allows, and the floor leaves no change worth making. */
  'at_margin_floor',
  /** The strategy asks for more, and this strategy does not raise prices. */
  'increase_not_allowed',
  /** The target is far away, but the largest change allowed in one run is smaller than the dead-band. */
  'change_limit_too_small',
] as const
export type HoldReason = (typeof HOLD_REASONS)[number]

export const REASON_CODES = [...MOVE_REASONS, ...HOLD_REASONS] as const
export type ReasonCode = (typeof REASON_CODES)[number]

/** A constraint that changed the number, in the order applied. */
export const STEP_CODES = ['margin_floor', 'max_change', 'no_increase', 'price_ending'] as const
export type StepCode = (typeof STEP_CODES)[number]
export type ConstraintStep = Readonly<{ code: StepCode; beforeCents: number; afterCents: number }>

/** What the engine notes about a result without changing it. */
export const ENGINE_FLAGS = ['below_floor_now', 'ending_skipped'] as const
export type EngineFlag = (typeof ENGINE_FLAGS)[number]

export type Strategy = Readonly<{ type: StrategyType; params: StrategyParams }>

export type EngineInput = Readonly<{
  /** What a shopper pays for our product now. Null when no usable price is on file. */
  currentPriceCents: number | null
  /** Null when the product has no cost row. */
  unitCostCents: number | null
  /** The competitor's price for our pack size, when a comparison may move the price. */
  competitorEquivCents: number | null
  /** Why no comparison may move the price. Null exactly when `competitorEquivCents` is set. */
  ineligibleReason: IneligibleReason | null
  strategy: Strategy
}>

export type PriceDecision = Readonly<{
  action: RecommendationAction
  reasonCode: ReasonCode
  /** The strategy's price before any constraint. Null when the strategy was not applied. */
  targetPriceCents: number | null
  /** Equal to the current price on a hold. Null only when the current price is unknown. */
  recommendedPriceCents: number | null
  /** Null without a cost row. */
  floorPriceCents: number | null
  steps: readonly ConstraintStep[]
  flags: readonly EngineFlag[]
}>
