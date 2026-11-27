import { applyBps, BPS_SCALE, cents, divideRounded } from '../money/money'
import type { PerformanceTier } from '../normalize/types'
import { integerBetween, randomFrom, seedFromText } from '../random/prng'

/**
 * Simulated cost and weekly volume (design doc 11). No real cost data exists
 * in Phase 0, so both are made up once per product, from its first observed
 * price, and then held fixed: margins move when prices move, and the margin
 * floor can bind.
 *
 * The draw depends on the global seed and the product's own item number only.
 * Adding products never changes the numbers of the others.
 */

type Range = Readonly<{ min: number; max: number }>

export type SimulationSettings = Readonly<{
  /** Margin on the first observed price, drawn evenly between the bounds, by performance tier. */
  marginBps: Readonly<Record<PerformanceTier, Range>>
  /** Weekly units before scaling, by performance tier. */
  baseWeeklyUnits: Readonly<Record<PerformanceTier, number>>
  /** The volume multiplier at each equal step of the draw, in basis points, rising. The last steps are the long tail. */
  unitQuantilesBps: readonly number[]
  /** Larger packs sell fewer units. The first entry whose `maxPack` is not below the pack count applies. */
  packScale: readonly Readonly<{ maxPack: number; bps: number }>[]
  /** For packs larger than every entry of `packScale`. */
  largePackBps: number
}>

export type CostSubject = Readonly<{
  /** The retailer's item number: with the global seed, the whole source of the draw. */
  externalId: string
  /** The first observed price. */
  basisPriceCents: number
  performanceTier: PerformanceTier
  packCount: number | null
}>

export type SimulatedCost = Readonly<{ unitCostCents: number; weeklyUnits: number; marginBps: number }>

const STEPS_PER_QUANTILE = 1_000
const MIN_COST_CENTS = 1
const MIN_WEEKLY_UNITS = 1

/** A multiplier read off the quantile table, with straight lines between its points. */
function longTailBps(random: () => number, quantiles: readonly number[]): number {
  const draw = integerBetween(random, 0, (quantiles.length - 1) * STEPS_PER_QUANTILE - 1)
  const segment = Math.floor(draw / STEPS_PER_QUANTILE)
  const within = draw % STEPS_PER_QUANTILE
  return quantiles[segment] + divideRounded((quantiles[segment + 1] - quantiles[segment]) * within, STEPS_PER_QUANTILE, 'floor')
}

function packScaleBps(packCount: number | null, settings: SimulationSettings): number {
  if (packCount === null) return settings.packScale[0]?.bps ?? BPS_SCALE
  return settings.packScale.find((entry) => packCount <= entry.maxPack)?.bps ?? settings.largePackBps
}

export function simulateCost(subject: CostSubject, globalSeed: number, settings: SimulationSettings): SimulatedCost {
  const random = randomFrom(seedFromText(`${globalSeed}:${subject.externalId}`))
  // The order of the draws is part of the result: margin first, then volume.
  const range = settings.marginBps[subject.performanceTier]
  const marginBps = integerBetween(random, range.min, range.max)
  const multiplierBps = longTailBps(random, settings.unitQuantilesBps)
  const scaled = settings.baseWeeklyUnits[subject.performanceTier] * multiplierBps * packScaleBps(subject.packCount, settings)
  return {
    marginBps,
    unitCostCents: Math.max(MIN_COST_CENTS, applyBps(cents(subject.basisPriceCents), BPS_SCALE - marginBps, 'half_away_from_zero')),
    weeklyUnits: Math.max(MIN_WEEKLY_UNITS, divideRounded(scaled, BPS_SCALE * BPS_SCALE, 'half_away_from_zero')),
  }
}
