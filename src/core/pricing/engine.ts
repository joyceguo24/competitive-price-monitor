import { applyBps, BPS_SCALE, cents, divideRounded } from '../money/money'
import { chooseEnding, hasAllowedEnding, isInsideBand } from './endings'
import { floorPriceCents } from './margin'
import type { StrategyParams } from './strategy-params'
import type { ConstraintStep, EngineFlag, EngineInput, HoldReason, MoveReason, PriceDecision, StepCode, Strategy } from './types'

/**
 * The recommendation engine (design doc 10): a pure function of the
 * competitor's price, our price, our cost and the strategy. Same inputs, same
 * output; every value is integer cents.
 *
 * When constraints conflict, the margin floor outranks the largest allowed
 * change, which outranks the price ending, which outranks the strategy's
 * target.
 */

const MIN_PRICE_CENTS = 1

/** The strategy's price before any constraint. Derived from the competitor alone, so repeated runs converge. */
export function strategyTarget(strategy: Strategy, competitorEquivCents: number): number {
  const { type, params } = strategy
  if (type === 'match') return competitorEquivCents
  // Rounded down, so a beat is never less than the amount asked for.
  const beaten = type === 'beat_pct' ? applyBps(cents(competitorEquivCents), BPS_SCALE - params.beat_bps, 'floor') : competitorEquivCents - params.beat_cents
  return Math.max(MIN_PRICE_CENTS, beaten)
}

type Interval = Readonly<{ lower: number; upper: number; maxDown: number; maxUp: number }>

/** Where the price may land this run. The floor wins over everything: when it lies above the band, the interval is the floor alone. */
function feasibleInterval(current: number, floor: number, params: StrategyParams): Interval {
  const maxDown = divideRounded(current * (BPS_SCALE - params.max_change_bps), BPS_SCALE, 'ceil')
  const maxUp = params.allow_increase ? divideRounded(current * (BPS_SCALE + params.max_change_bps), BPS_SCALE, 'floor') : current
  const lower = Math.max(floor, maxDown)
  return lower > maxUp ? { lower: floor, upper: floor, maxDown, maxUp } : { lower, upper: maxUp, maxDown, maxUp }
}

/**
 * The constraints that stood between the target and where the price may
 * land, each under its own name. A target below the interval was stopped by
 * whichever of the floor and the change limit lies higher. One above it was
 * stopped by the change limit.
 *
 * When the floor lies above everything the limit allows and the target does
 * too, both are recorded: the limit as holding the price back, the floor as
 * lifting it past the limit. That is so even when the price lands exactly
 * where it was aimed, as when the floor is itself the target: a rise larger
 * than the strategy allows always says which rule overruled the limit.
 */
function clampSteps(target: number, clamped: number, interval: Interval, floor: number, params: StrategyParams): readonly ConstraintStep[] {
  const limit: StepCode = params.allow_increase ? 'max_change' : 'no_increase'
  if (clamped > interval.maxUp && target > interval.maxUp) {
    return [
      { code: limit, beforeCents: target, afterCents: interval.maxUp },
      { code: 'margin_floor', beforeCents: interval.maxUp, afterCents: clamped },
    ]
  }
  if (clamped === target) return []
  if (target < clamped) return [{ code: floor >= interval.maxDown ? 'margin_floor' : 'max_change', beforeCents: target, afterCents: clamped }]
  return [{ code: limit, beforeCents: target, afterCents: clamped }]
}

type Solved = Readonly<{
  action: PriceDecision['action']
  price: number
  /** Where the constraints put the target, before any ending. */
  clamped: number
  steps: readonly ConstraintStep[]
  flags: readonly EngineFlag[]
  heldBy: StepCode | null
}>

/** Applies the constraints to a target, in order of rank, and records each one that changed the number. */
function solve(current: number, target: number, floor: number, params: StrategyParams, prefersAtOrBelow: boolean): Solved {
  const isBelowFloor = current < floor
  const interval = feasibleInterval(current, floor, params)
  const clamped = Math.min(Math.max(target, interval.lower), interval.upper)
  const clampStep = clampSteps(target, clamped, interval, floor, params)
  const baseFlags: readonly EngineFlag[] = isBelowFloor ? ['below_floor_now'] : []
  // The dead-band is judged on where the constraints put the price; it never holds a price that is below its floor.
  if (clamped === current || (!isBelowFloor && isInsideBand(Math.abs(clamped - current), current, params.dead_band))) {
    return { action: 'hold', price: current, clamped, steps: clampStep, flags: baseFlags, heldBy: clampStep[0]?.code ?? null }
  }
  // An interval of one price leaves no room for an ending: none is looked for, and none is reported as passed over.
  const needsEnding = interval.lower < interval.upper && params.allowed_endings.length > 0 && !hasAllowedEnding(clamped, params.allowed_endings)
  const ending = needsEnding ? chooseEnding({ currentCents: current, clampedCents: clamped, lowerCents: interval.lower, upperCents: interval.upper, params, prefersAtOrBelow, isBelowFloor }) : null
  const price = ending ?? clamped
  return {
    action: price > current ? 'increase' : 'decrease',
    price,
    clamped,
    steps: ending === null ? clampStep : [...clampStep, { code: 'price_ending', beforeCents: clamped, afterCents: ending }],
    flags: needsEnding && ending === null ? [...baseFlags, 'ending_skipped'] : baseFlags,
    heldBy: null,
  }
}

/** Why a price holds when a constraint stopped the target within the dead-band of the price. With no constraint, the target itself is that close. */
const HOLD_BY_STEP: Readonly<Partial<Record<StepCode, HoldReason>>> = { margin_floor: 'at_margin_floor', no_increase: 'increase_not_allowed', max_change: 'change_limit_too_small' }

const hold = (reasonCode: HoldReason, current: number | null, floor: number | null, target: number | null = null): PriceDecision => ({
  action: 'hold',
  reasonCode,
  targetPriceCents: target,
  recommendedPriceCents: current,
  floorPriceCents: floor,
  steps: [],
  flags: [],
})

const decided = (solved: Solved, reasonCode: MoveReason | HoldReason, target: number, floor: number): PriceDecision => ({
  action: solved.action,
  reasonCode,
  targetPriceCents: target,
  recommendedPriceCents: solved.price,
  floorPriceCents: floor,
  steps: solved.steps,
  flags: solved.flags,
})

export function recommendPrice(input: EngineInput): PriceDecision {
  const { currentPriceCents: current, unitCostCents: cost, competitorEquivCents: competitor, strategy } = input
  const floor = cost === null ? null : floorPriceCents(cost, strategy.params.floor_margin_bps)
  if (current === null) return hold('no_current_price', null, floor)
  const ineligible = competitor === null ? (input.ineligibleReason ?? 'no_comparison') : input.ineligibleReason
  if (ineligible !== null || competitor === null) {
    // A price below its floor is corrected whether or not anything can be compared.
    if (floor === null || current >= floor) return hold(ineligible ?? 'no_comparison', current, floor)
    return decided(solve(current, floor, floor, strategy.params, false), 'floor_correction', floor, floor)
  }
  if (floor === null) return hold('no_cost', current, null)
  const target = strategyTarget(strategy, competitor)
  const solved = solve(current, target, floor, strategy.params, strategy.type !== 'match')
  if (solved.action === 'hold') return decided(solved, (solved.heldBy === null ? undefined : HOLD_BY_STEP[solved.heldBy]) ?? 'within_dead_band', target, floor)
  // Below the floor, and the constraints put the price at the floor: the floor is why it moves, not the competitor.
  const isFloorDriven = current < floor && solved.clamped === floor
  return decided(solved, isFloorDriven ? 'floor_correction' : strategy.type === 'match' ? 'match_competitor' : 'beat_competitor', target, floor)
}
