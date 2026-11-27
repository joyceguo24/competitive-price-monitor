import { judgeEligibility, type AdvisoryFlag, type Eligibility, type PricedComparison } from './eligibility'
import { recommendPrice } from './engine'
import { marginBps } from './margin'
import type { ConstraintStep, EngineFlag, ReasonCode, RecommendationAction, Strategy } from './types'

/**
 * One row of `price_recommendations`, before it has a run: the comparison
 * that may move the price, the engine's decision, and the margins.
 */

export type RecommendationFlag = EngineFlag | AdvisoryFlag

export type RecommendationDraft = Readonly<{
  currentPriceCents: number | null
  /** The strategy's price before any constraint. Null when the strategy was not applied. */
  targetPriceCents: number | null
  /** Equal to the current price on a hold. */
  recommendedPriceCents: number | null
  action: RecommendationAction
  reasonCode: ReasonCode
  steps: readonly ConstraintStep[]
  /** What the engine noted, then what the comparison carried. */
  flags: readonly RecommendationFlag[]
  floorPriceCents: number | null
  unitCostCents: number | null
  marginBeforeBps: number | null
  marginAfterBps: number | null
  /** (recommended - current) x simulated weekly units: the weekly margin effect if volume does not react to price. */
  estWeeklyMarginDeltaCents: number | null
}>

export type RecommendationInput<C extends PricedComparison> = Readonly<{
  /** The product's comparison rows of this run, one for each competitor. */
  comparisons: readonly C[]
  currentPriceCents: number | null
  unitCostCents: number | null
  weeklyUnits: number | null
  strategy: Strategy
}>

type Chosen<C> = Readonly<{ comparison: C | null; eligibility: Eligibility }>

/** Of several competitors, the lowest price that may move ours. With none, the first row and its reason. */
function chooseComparison<C extends PricedComparison>(comparisons: readonly C[], strategy: Strategy): Chosen<C> {
  const judged = comparisons.map((comparison) => ({ comparison, eligibility: judgeEligibility(comparison, strategy.params) }))
  const lowest = judged.reduce<Chosen<C> | null>((best, candidate) => {
    const price = candidate.eligibility.competitorEquivCents
    if (price === null) return best
    return best === null || price < (best.eligibility.competitorEquivCents ?? price) ? candidate : best
  }, null)
  return lowest ?? judged[0] ?? { comparison: null, eligibility: judgeEligibility(null, strategy.params) }
}

const marginOf = (priceCents: number | null, unitCostCents: number | null): number | null => (priceCents === null || unitCostCents === null || priceCents <= 0 ? null : marginBps(priceCents, unitCostCents))

export function draftRecommendation<C extends PricedComparison>(input: RecommendationInput<C>): Readonly<{ comparison: C | null; draft: RecommendationDraft }> {
  const { currentPriceCents, unitCostCents, weeklyUnits, strategy } = input
  const { comparison, eligibility } = chooseComparison(input.comparisons, strategy)
  const decision = recommendPrice({ currentPriceCents, unitCostCents, competitorEquivCents: eligibility.competitorEquivCents, ineligibleReason: eligibility.ineligibleReason, strategy })
  const recommended = decision.recommendedPriceCents
  const hasEffect = currentPriceCents !== null && recommended !== null && weeklyUnits !== null && unitCostCents !== null
  return {
    comparison,
    draft: {
      currentPriceCents,
      targetPriceCents: decision.targetPriceCents,
      recommendedPriceCents: recommended,
      action: decision.action,
      reasonCode: decision.reasonCode,
      steps: decision.steps,
      flags: [...decision.flags, ...eligibility.flags],
      floorPriceCents: decision.floorPriceCents,
      unitCostCents,
      marginBeforeBps: marginOf(currentPriceCents, unitCostCents),
      marginAfterBps: marginOf(recommended, unitCostCents),
      estWeeklyMarginDeltaCents: hasEffect ? (recommended - currentPriceCents) * weeklyUnits : null,
    },
  }
}
