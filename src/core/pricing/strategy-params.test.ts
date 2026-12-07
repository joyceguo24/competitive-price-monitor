import { describe, expect, it } from 'vitest'
import { strategyParamsSchema, type StrategyParams } from './strategy-params'

const VALID: StrategyParams = {
  schema_version: 1,
  beat_bps: 500,
  beat_cents: 0,
  floor_margin_bps: 1_500,
  max_change_bps: 1_500,
  allowed_endings: [97, 99],
  ending_tolerance: { min_cents: 5, bps: 300 },
  dead_band: { min_cents: 5, bps: 100 },
  eligible_match_types: ['exact', 'equivalent'],
  min_confidence: 0.85,
  pack_ratio_bps: { min: 5_000, max: 20_000 },
  allow_increase: true,
  hold_price_in_doubt: true,
}

const problemOf = (params: unknown): string | undefined => {
  const parsed = strategyParamsSchema.safeParse(params)
  return parsed.success ? undefined : parsed.error.issues[0]?.message
}

describe('strategyParamsSchema', () => {
  it('accepts the seeded settings unchanged', () => {
    expect(strategyParamsSchema.parse(VALID)).toEqual(VALID)
  })

  it('reads a version stored before the hold on a price in doubt existed as one that does not hold', () => {
    const stored = Object.fromEntries(Object.entries(VALID).filter(([key]) => key !== 'hold_price_in_doubt'))
    expect(strategyParamsSchema.parse(stored)).toEqual({ ...VALID, hold_price_in_doubt: false })
    expect(strategyParamsSchema.parse({ ...VALID, hold_price_in_doubt: false }).hold_price_in_doubt).toBe(false)
    expect(problemOf({ ...VALID, hold_price_in_doubt: 'yes' })).toBeDefined()
  })

  it('refuses pack bounds the wrong way round, and an ending named twice', () => {
    expect(problemOf({ ...VALID, pack_ratio_bps: { min: 20_000, max: 5_000 } })).toBe('pack_ratio_bps.min must not exceed pack_ratio_bps.max')
    expect(problemOf({ ...VALID, allowed_endings: [99, 99] })).toBe('allowed_endings must not repeat')
  })

  it('refuses a change limit no larger than the dead-band: no price could ever move', () => {
    expect(problemOf({ ...VALID, max_change_bps: 100 })).toBe('max_change_bps must exceed dead_band.bps, or no price could ever move')
    expect(problemOf({ ...VALID, max_change_bps: 50 })).toBe('max_change_bps must exceed dead_band.bps, or no price could ever move')
    expect(problemOf({ ...VALID, max_change_bps: 101 })).toBeUndefined()
  })

  it('refuses a margin floor of the whole price, a share outside 0 to 100%, and no match type at all', () => {
    expect(problemOf({ ...VALID, floor_margin_bps: 10_000 })).toBeDefined()
    expect(problemOf({ ...VALID, beat_bps: 10_001 })).toBeDefined()
    expect(problemOf({ ...VALID, eligible_match_types: [] })).toBeDefined()
    expect(problemOf({ ...VALID, schema_version: 2 })).toBeDefined()
  })
})
