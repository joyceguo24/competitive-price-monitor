import { describe, expect, it } from 'vitest'
import { strategyParamsSchema } from '@/core/pricing/strategy-params'
import { SEED_STRATEGIES } from './seed-data'

describe('seeded strategies', () => {
  it('pass the settings schema as they stand', () => {
    for (const strategy of SEED_STRATEGIES) {
      expect(strategyParamsSchema.parse(strategy.params)).toEqual(strategy.params)
    }
  })

  it('are Match and Beat by 5%, alike in everything but the undercut', () => {
    const [match, beat] = SEED_STRATEGIES
    expect([match.name, match.strategyType, match.params.beat_bps]).toEqual(['Match', 'match', 0])
    expect([beat.name, beat.strategyType, beat.params.beat_bps]).toEqual(['Beat by 5%', 'beat_pct', 500])
    expect({ ...beat.params, beat_bps: 0 }).toEqual(match.params)
  })

  it('act on the same item only: another pack size carries the price difference between pack sizes', () => {
    expect(SEED_STRATEGIES.map((strategy) => strategy.params.eligible_match_types)).toEqual([['exact'], ['exact']])
  })

  it('hold our price when the competitor price is in doubt', () => {
    expect(SEED_STRATEGIES.map((strategy) => strategy.params.hold_price_in_doubt)).toEqual([true, true])
  })
})
