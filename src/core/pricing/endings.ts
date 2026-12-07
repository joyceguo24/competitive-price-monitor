import { BPS_SCALE } from '../money/money'
import type { StrategyParams } from './strategy-params'

/**
 * Price endings (design doc 10.3): after the constraints, the price may move
 * to a nearby allowed ending such as .97 or .99. An ending is taken only
 * where the price can rest: from the ending, the target must be inside the
 * dead-band, so the next run holds. The first design allowed any ending
 * within the tolerance, and that broke its own invariants: a $9.99 item with
 * a target of $9.75 snapped to $9.97 and was then held short of the target
 * for ever, and an ending far past a target was undone by the next run.
 */

const CENTS_PER_DOLLAR = 100

type Band = Readonly<{ min_cents: number; bps: number }>

/** True when a distance is smaller than the larger of the band's two measures, taken on `baseCents`. */
export function isInsideBand(distanceCents: number, baseCents: number, band: Band): boolean {
  return distanceCents < band.min_cents || distanceCents * BPS_SCALE < baseCents * band.bps
}

/** True when a distance is at most the larger of the band's two measures. */
const isWithinTolerance = (distanceCents: number, baseCents: number, band: Band): boolean =>
  distanceCents <= band.min_cents || distanceCents * BPS_SCALE <= baseCents * band.bps

export type EndingRequest = Readonly<{
  currentCents: number
  /** The strategy's price after the floor and the largest allowed change. Differs from the current price. */
  clampedCents: number
  /** The feasible interval, both ends included. */
  lowerCents: number
  upperCents: number
  params: Pick<StrategyParams, 'allowed_endings' | 'ending_tolerance' | 'dead_band'>
  /** Beat strategies prefer an ending at or below the target. */
  prefersAtOrBelow: boolean
  /** A price below its floor moves whatever the dead-band says. */
  isBelowFloor: boolean
}>

/** The three prices with each allowed ending that lie nearest the target: no other can be the nearest admissible one. */
function candidatesNear(clampedCents: number, endings: readonly number[]): readonly number[] {
  const dollar = Math.floor(clampedCents / CENTS_PER_DOLLAR) * CENTS_PER_DOLLAR
  return endings.flatMap((ending) => [dollar - CENTS_PER_DOLLAR + ending, dollar + ending, dollar + CENTS_PER_DOLLAR + ending]).filter((price) => price > 0)
}

function isAdmissible(price: number, request: EndingRequest): boolean {
  const { currentCents, clampedCents, lowerCents, upperCents, params } = request
  const fromTarget = Math.abs(price - clampedCents)
  if (price < lowerCents || price > upperCents) return false
  if (!isWithinTolerance(fromTarget, clampedCents, params.ending_tolerance)) return false
  // Never farther from the target than the price is now.
  if (fromTarget > Math.abs(currentCents - clampedCents)) return false
  // The move must still be a move: an ending beside the current price would be no change worth making.
  if (price === currentCents) return false
  if (!request.isBelowFloor && isInsideBand(Math.abs(price - currentCents), currentCents, params.dead_band)) return false
  // The price must be able to rest there: seen from the ending, the target is inside the dead-band.
  return isInsideBand(fromTarget, price, params.dead_band)
}

/**
 * The allowed ending to use instead of the clamped price, or null when none
 * is admissible (the clamped price is then kept). Nearest to the target
 * wins; of two equally near, the lower.
 */
export function chooseEnding(request: EndingRequest): number | null {
  const admissible = candidatesNear(request.clampedCents, request.params.allowed_endings).filter((price) => isAdmissible(price, request))
  const atOrBelow = admissible.filter((price) => price <= request.clampedCents)
  const pool = request.prefersAtOrBelow && atOrBelow.length > 0 ? atOrBelow : admissible
  const distance = (price: number): number => Math.abs(price - request.clampedCents)
  return pool.reduce<number | null>((best, price) => {
    if (best === null) return price
    return distance(price) < distance(best) || (distance(price) === distance(best) && price < best) ? price : best
  }, null)
}

/** True when the price already ends in one of the allowed endings. */
export const hasAllowedEnding = (priceCents: number, endings: readonly number[]): boolean => endings.includes(priceCents % CENTS_PER_DOLLAR)
