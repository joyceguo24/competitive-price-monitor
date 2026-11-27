import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { PERFORMANCE_TIERS } from '../normalize/types'
import { simulateCost, type CostSubject, type SimulationSettings } from './simulate'

const SETTINGS: SimulationSettings = {
  marginBps: {
    economy: { min: 1_800, max: 3_000 },
    standard: { min: 2_500, max: 4_000 },
    premium: { min: 3_000, max: 4_500 },
    unknown: { min: 2_200, max: 3_800 },
  },
  baseWeeklyUnits: { economy: 30, standard: 24, premium: 14, unknown: 20 },
  unitQuantilesBps: [2_500, 4_000, 5_200, 6_400, 7_700, 9_200, 11_000, 13_500, 17_500, 26_000, 60_000],
  packScale: [
    { maxPack: 4, bps: 10_000 },
    { maxPack: 8, bps: 8_500 },
    { maxPack: 16, bps: 6_500 },
    { maxPack: 24, bps: 5_000 },
  ],
  largePackBps: 3_500,
}
const SEED = 20_261_124

const subject = (overrides: Partial<CostSubject> = {}): CostSubject => ({ externalId: '910001', basisPriceCents: 1_898, performanceTier: 'standard', packCount: 8, ...overrides })

describe('simulateCost', () => {
  it('gives the same cost and volume for the same product and seed, every time', () => {
    expect(simulateCost(subject(), SEED, SETTINGS)).toEqual(simulateCost(subject(), SEED, SETTINGS))
  })

  it('depends on the product and on the seed, and on nothing else', () => {
    const base = simulateCost(subject(), SEED, SETTINGS)
    expect(simulateCost(subject({ externalId: '910002' }), SEED, SETTINGS)).not.toEqual(base)
    expect(simulateCost(subject(), SEED + 1, SETTINGS)).not.toEqual(base)
  })

  it('draws the margin from the range of the performance tier and takes it off the first price', () => {
    for (const tier of PERFORMANCE_TIERS) {
      const cost = simulateCost(subject({ performanceTier: tier }), SEED, SETTINGS)
      expect(cost.marginBps).toBeGreaterThanOrEqual(SETTINGS.marginBps[tier].min)
      expect(cost.marginBps).toBeLessThanOrEqual(SETTINGS.marginBps[tier].max)
      // Half-up rounding of 1,898 x (1 - margin).
      expect(cost.unitCostCents).toBe(Math.round((1_898 * (10_000 - cost.marginBps)) / 10_000))
    }
  })

  it('uses every part of the margin range across many products', () => {
    const margins = Array.from({ length: 400 }, (_, index) => simulateCost(subject({ externalId: `SIM-${index}` }), SEED, SETTINGS).marginBps)
    expect(Math.min(...margins)).toBeLessThan(2_600)
    expect(Math.max(...margins)).toBeGreaterThan(3_900)
  })

  it('sells fewer of a larger pack, all else equal', () => {
    const units = (packCount: number | null): number => simulateCost(subject({ packCount }), SEED, SETTINGS).weeklyUnits
    expect(units(4)).toBeGreaterThan(units(16))
    expect(units(16)).toBeGreaterThan(units(48))
    // A pack count nobody could read is treated as the smallest pack.
    expect(units(null)).toBe(units(4))
  })

  it('has a long tail: most products sell near the base, a few several times it', () => {
    const units = Array.from({ length: 600 }, (_, index) => simulateCost(subject({ externalId: `SIM-${index}`, packCount: 4 }), SEED, SETTINGS).weeklyUnits).sort((a, b) => a - b)
    const median = units[300]
    expect(median).toBeGreaterThan(15)
    expect(median).toBeLessThan(30)
    expect(units[units.length - 1]).toBeGreaterThan(median * 3)
  })

  it('never gives a cost or a volume below one, and always whole numbers', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 12 }), fc.integer({ min: 1, max: 500_000 }), fc.constantFrom(...PERFORMANCE_TIERS), fc.option(fc.integer({ min: 1, max: 200 }), { nil: null }), (externalId, basisPriceCents, performanceTier, packCount) => {
        const cost = simulateCost({ externalId, basisPriceCents, performanceTier, packCount }, SEED, SETTINGS)
        expect(Number.isSafeInteger(cost.unitCostCents) && cost.unitCostCents >= 1).toBe(true)
        expect(Number.isSafeInteger(cost.weeklyUnits) && cost.weeklyUnits >= 1).toBe(true)
        expect(cost.unitCostCents).toBeLessThanOrEqual(basisPriceCents)
      }),
    )
  })
})
