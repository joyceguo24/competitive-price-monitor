import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { BPS_SCALE } from '../money/money'
import { recommendPrice, strategyTarget } from './engine'
import { floorPriceCents, meetsFloor } from './margin'
import type { StrategyParams } from './strategy-params'
import { INELIGIBLE_REASONS, STRATEGY_TYPES, type EngineInput, type PriceDecision } from './types'

/**
 * The invariants of design doc 10.4, checked over random prices, costs and
 * strategy settings (far wider than the seeded ones, so a later change of a
 * setting cannot quietly break one). Exit criterion 5 rests on the first.
 */

/** Raise it for a soak run: `PROPERTY_RUNS=300000 npx vitest run src/core/pricing/engine.property.test.ts`. */
const RUNS = { numRuns: Number(process.env.PROPERTY_RUNS ?? 3_000) }
const MAX_CENTS = 150_000

const band = fc.record({ min_cents: fc.integer({ min: 0, max: 25 }), bps: fc.integer({ min: 0, max: 1_500 }) })

const paramsArb: fc.Arbitrary<StrategyParams> = fc.record({
  schema_version: fc.constant(1 as const),
  beat_bps: fc.integer({ min: 0, max: 3_000 }),
  beat_cents: fc.integer({ min: 0, max: 800 }),
  floor_margin_bps: fc.integer({ min: 0, max: 6_000 }),
  max_change_bps: fc.integer({ min: 1, max: 5_000 }),
  allowed_endings: fc.uniqueArray(fc.integer({ min: 0, max: 99 }), { maxLength: 3 }),
  ending_tolerance: band,
  dead_band: fc.record({ min_cents: fc.integer({ min: 0, max: 25 }), bps: fc.integer({ min: 0, max: 600 }) }),
  eligible_match_types: fc.constant(['exact'] as const).map((types) => [...types]),
  min_confidence: fc.constant(0.85),
  pack_ratio_bps: fc.constant({ min: 5_000, max: 20_000 }),
  allow_increase: fc.boolean(),
  // The engine never reads it: which comparison may move a price is settled before the engine runs.
  hold_price_in_doubt: fc.boolean(),
})

/** Prices cluster where endings and bands interact: near each other, and near whole dollars. */
const priceArb = fc.oneof(fc.integer({ min: 1, max: MAX_CENTS }), fc.integer({ min: 300, max: 3_000 }))

const comparedArb: fc.Arbitrary<EngineInput> = fc.record({
  currentPriceCents: priceArb,
  unitCostCents: priceArb,
  competitorEquivCents: priceArb,
  ineligibleReason: fc.constant(null),
  strategy: fc.record({ type: fc.constantFrom(...STRATEGY_TYPES), params: paramsArb }),
})

/** Any input at all: with or without a cost, a price, or a comparison that may move the price. */
const anyInputArb: fc.Arbitrary<EngineInput> = fc.oneof(
  comparedArb,
  fc.record({
    currentPriceCents: fc.option(priceArb, { nil: null }),
    unitCostCents: fc.option(priceArb, { nil: null }),
    competitorEquivCents: fc.constant(null),
    ineligibleReason: fc.constantFrom(...INELIGIBLE_REASONS),
    strategy: fc.record({ type: fc.constantFrom(...STRATEGY_TYPES), params: paramsArb }),
  }),
  comparedArb.map((input) => ({ ...input, unitCostCents: null })),
)

/** Where the constraints put the strategy's price, before any ending. */
const clampedOf = (decision: PriceDecision): number | null => decision.steps.findLast((step) => step.code !== 'price_ending')?.afterCents ?? decision.targetPriceCents

const isBeyondDeadBand = (distance: number, base: number, params: StrategyParams): boolean =>
  distance > params.dead_band.min_cents && distance * BPS_SCALE > base * params.dead_band.bps

describe('pricing engine invariants (design doc 10.4)', () => {
  it('never recommends a price under the margin floor, and never leaves a price under its floor on hold', () => {
    fc.assert(
      fc.property(anyInputArb, (input) => {
        const decision = recommendPrice(input)
        const { currentPriceCents: current, unitCostCents: cost } = input
        if (current === null || cost === null) return
        const floorBps = input.strategy.params.floor_margin_bps
        if (decision.action !== 'hold') expect(meetsFloor(decision.recommendedPriceCents ?? 0, cost, floorBps)).toBe(true)
        if (current < floorPriceCents(cost, floorBps)) {
          expect(decision.action).toBe('increase')
          expect(decision.flags).toContain('below_floor_now')
          expect(meetsFloor(decision.recommendedPriceCents ?? 0, cost, floorBps)).toBe(true)
        }
      }),
      RUNS,
    )
  })

  it('keeps the price inside the largest allowed change, unless it was below its floor', () => {
    fc.assert(
      fc.property(anyInputArb, (input) => {
        const decision = recommendPrice(input)
        const current = input.currentPriceCents
        if (current === null || decision.recommendedPriceCents === null || decision.flags.includes('below_floor_now')) return
        const change = input.strategy.params.max_change_bps
        const moved = (decision.recommendedPriceCents - current) * BPS_SCALE
        expect(moved).toBeGreaterThanOrEqual(-current * change)
        expect(moved).toBeLessThanOrEqual(current * change)
        if (!input.strategy.params.allow_increase) expect(decision.recommendedPriceCents).toBeLessThanOrEqual(current)
      }),
      RUNS,
    )
  })

  it('never ends farther from the clamped target than the price was, and a beat never raises a price that is above its target', () => {
    fc.assert(
      fc.property(comparedArb, (input) => {
        const decision = recommendPrice(input)
        const current = input.currentPriceCents ?? 0
        const clamped = clampedOf(decision)
        if (clamped === null || decision.recommendedPriceCents === null || decision.flags.includes('below_floor_now')) return
        expect(Math.abs(decision.recommendedPriceCents - clamped)).toBeLessThanOrEqual(Math.abs(current - clamped))
        const target = strategyTarget(input.strategy, input.competitorEquivCents ?? 0)
        if (input.strategy.type !== 'match' && current > target) expect(decision.action).not.toBe('increase')
        // Whatever the strategy, a price above its target is never raised and one below it never cut.
        if (current > target) expect(decision.action).not.toBe('increase')
        if (current < target) expect(decision.action).not.toBe('decrease')
      }),
      RUNS,
    )
  })

  it('is stable: run again from the recommended price, it holds or moves on the same way', () => {
    fc.assert(
      fc.property(anyInputArb, (input) => {
        const first = recommendPrice(input)
        if (first.recommendedPriceCents === null) return
        const second = recommendPrice({ ...input, currentPriceCents: first.recommendedPriceCents })
        if (first.action === 'hold') expect(second.action).toBe('hold')
        else expect(['hold', first.action]).toContain(second.action)
        expect(second.targetPriceCents === null || first.targetPriceCents === null || second.targetPriceCents === first.targetPriceCents || first.reasonCode === 'floor_correction').toBe(true)
      }),
      RUNS,
    )
  })

  it('converges: run again and again, it comes to rest', () => {
    fc.assert(
      fc.property(anyInputArb, (input) => {
        // A 0.01% change a run could take thousands of runs; what is checked is that it never turns back.
        const steps = Array.from({ length: 12 }).reduce<readonly PriceDecision[]>((soFar) => {
          const last = soFar[soFar.length - 1]
          return last.recommendedPriceCents === null ? soFar : [...soFar, recommendPrice({ ...input, currentPriceCents: last.recommendedPriceCents })]
        }, [recommendPrice(input)])
        const moves = new Set(steps.map((step) => step.action).filter((action) => action !== 'hold'))
        expect(moves.size).toBeLessThanOrEqual(1)
        const firstHold = steps.findIndex((step) => step.action === 'hold')
        if (firstHold >= 0) expect(steps.slice(firstHold).every((step) => step.action === 'hold')).toBe(true)
      }),
      RUNS,
    )
  })

  it('makes progress: a clamped target beyond the dead-band is never a hold', () => {
    fc.assert(
      fc.property(comparedArb, (input) => {
        const decision = recommendPrice(input)
        const current = input.currentPriceCents ?? 0
        const clamped = clampedOf(decision)
        if (clamped === null) return
        if (isBeyondDeadBand(Math.abs(clamped - current), current, input.strategy.params)) expect(decision.action).not.toBe('hold')
      }),
      RUNS,
    )
  })

  it('records steps that follow on from one another, each true to its name', () => {
    fc.assert(
      fc.property(comparedArb, (input) => {
        const decision = recommendPrice(input)
        const current = input.currentPriceCents ?? 0
        const { params } = input.strategy
        const { steps } = decision
        if (steps.length === 0) return
        expect(steps[0].beforeCents).toBe(decision.targetPriceCents)
        steps.slice(1).forEach((step, index) => expect(step.beforeCents).toBe(steps[index].afterCents))
        if (decision.action !== 'hold') expect(steps.at(-1)?.afterCents).toBe(decision.recommendedPriceCents)
        for (const step of steps) {
          // The floor only ever lifts a price, and lifts it to the floor exactly.
          if (step.code === 'margin_floor') {
            expect(step.afterCents).toBeGreaterThan(step.beforeCents)
            expect(step.afterCents).toBe(decision.floorPriceCents)
          }
          // A strategy that raises nothing brings the target back to the price, no further.
          if (step.code === 'no_increase') expect(step.afterCents).toBe(current)
          // The change limit leaves the price inside the limit.
          if (step.code === 'max_change') expect(Math.abs(step.afterCents - current) * BPS_SCALE).toBeLessThanOrEqual(current * params.max_change_bps)
        }
      }),
      RUNS,
    )
  })

  it('never calls a hold close to its target when the target is far away', () => {
    fc.assert(
      fc.property(comparedArb, (input) => {
        const decision = recommendPrice(input)
        const current = input.currentPriceCents ?? 0
        if (decision.reasonCode !== 'within_dead_band' || decision.targetPriceCents === null) return
        expect(isBeyondDeadBand(Math.abs(decision.targetPriceCents - current), current, input.strategy.params)).toBe(false)
      }),
      RUNS,
    )
  })

  it('works in whole cents throughout, and a hold never changes the price', () => {
    fc.assert(
      fc.property(anyInputArb, (input) => {
        const decision = recommendPrice(input)
        const values = [decision.targetPriceCents, decision.recommendedPriceCents, decision.floorPriceCents, ...decision.steps.flatMap((step) => [step.beforeCents, step.afterCents])]
        for (const value of values) if (value !== null) expect(Number.isSafeInteger(value) && value > 0).toBe(true)
        if (decision.action === 'hold') expect(decision.recommendedPriceCents).toBe(input.currentPriceCents)
        else expect(decision.recommendedPriceCents).not.toBe(input.currentPriceCents)
        // Each recorded step starts where the one before it ended.
        decision.steps.slice(1).forEach((step, index) => expect(step.beforeCents).toBe(decision.steps[index].afterCents))
      }),
      RUNS,
    )
  })

  it('gives the same answer for the same input', () => {
    fc.assert(
      fc.property(anyInputArb, (input) => {
        expect(recommendPrice(structuredClone(input))).toEqual(recommendPrice(input))
      }),
      RUNS,
    )
  })
})
