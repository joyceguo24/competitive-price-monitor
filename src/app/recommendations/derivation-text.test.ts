import { describe, expect, it } from 'vitest'
import type { StrategyParams } from '@/core/pricing/strategy-params'
import { changeText, outcomeText, outlierText, sourceText, strategySettings, weeklyEffectText } from './derivation-text'

const PARAMS: StrategyParams = {
  schema_version: 1,
  beat_bps: 500,
  beat_cents: 25,
  floor_margin_bps: 1_500,
  max_change_bps: 1_500,
  allowed_endings: [97, 99],
  ending_tolerance: { min_cents: 5, bps: 300 },
  dead_band: { min_cents: 5, bps: 100 },
  eligible_match_types: ['exact', 'equivalent'],
  min_confidence: 0.85,
  pack_ratio_bps: { min: 5_000, max: 20_000 },
  allow_increase: true,
}

describe('recommendation derivation text', () => {
  it('says what a recommendation does to the price', () => {
    expect(outcomeText({ action: 'decrease', currentPriceCents: 1_000, recommendedPriceCents: 899 })).toBe('Cut from $10.00 to $8.99')
    expect(outcomeText({ action: 'increase', currentPriceCents: 800, recommendedPriceCents: 899 })).toBe('Raise from $8.00 to $8.99')
    expect(outcomeText({ action: 'hold', currentPriceCents: 1_000, recommendedPriceCents: 1_000 })).toBe('Hold at $10.00')
    expect(outcomeText({ action: 'hold', currentPriceCents: null, recommendedPriceCents: null })).toBe('Hold: there is no usable price of ours to change')
  })

  it('writes the change in money and as a share of the current price, and nothing for a hold', () => {
    expect(changeText({ currentPriceCents: 1_000, recommendedPriceCents: 899 })).toBe('-$1.01 (-10.1%)')
    expect(changeText({ currentPriceCents: 800, recommendedPriceCents: 899 })).toBe('+$0.99 (+12.4%)')
    expect(changeText({ currentPriceCents: 1_000, recommendedPriceCents: 1_000 })).toBe('')
    expect(changeText({ currentPriceCents: null, recommendedPriceCents: null })).toBe('')
  })

  it('writes the weekly effect as the change times the weekly units', () => {
    expect(weeklyEffectText({ currentPriceCents: 1_000, recommendedPriceCents: 899, estWeeklyMarginDeltaCents: -1_010 }, 10)).toBe('-$10.10 a week: -$1.01 a pack on 10 packs a week')
    expect(weeklyEffectText({ currentPriceCents: 800, recommendedPriceCents: 899, estWeeklyMarginDeltaCents: 99 }, 1)).toBe('+$0.99 a week: +$0.99 a pack on 1 pack a week')
    // The units on file may have been edited since the run: the stored effect is stated alone then.
    expect(weeklyEffectText({ currentPriceCents: 1_000, recommendedPriceCents: 899, estWeeklyMarginDeltaCents: -1_010 }, 12)).toBe('-$10.10 a week')
    expect(weeklyEffectText({ currentPriceCents: 1_000, recommendedPriceCents: 899, estWeeklyMarginDeltaCents: -1_010 }, null)).toBe('-$10.10 a week')
    expect(weeklyEffectText({ currentPriceCents: 1_000, recommendedPriceCents: 1_000, estWeeklyMarginDeltaCents: null }, 10)).toBe('')
  })

  it('names where a price reading came from', () => {
    expect(sourceText('import:simulated/lowes-batteries-simulated.csv')).toBe('Price sheet simulated/lowes-batteries-simulated.csv')
    expect(sourceText('serpapi:home_depot?q=batteries&store_id=6891')).toBe('Data API request home_depot?q=batteries&store_id=6891')
    expect(sourceText('test://reading/1')).toBe('test://reading/1')
    expect(sourceText(null)).toBe('Not recorded')
  })

  it('lists the settings of a strategy version in reading order', () => {
    expect(strategySettings('match', PARAMS)).toEqual([
      ['Aims at', 'The competitor’s price for our pack size'],
      ['Margin floor', '15% of the price'],
      ['Largest change in one run', '15% either way'],
      ['Price endings', '.97 or .99, when one lies within $0.05 or 3% of the price aimed at, whichever is larger, and so near it that the next run would leave the price alone'],
      ['Raises', 'Allowed'],
      ['Acts on', 'Same item; Same product, another pack size'],
      ['Least match confidence', '85%'],
      ['Pack sizes', 'From 0.5 to 2 times ours'],
      ['Leaves a price alone within', '$0.05 or 1% of it, whichever is larger'],
    ])
  })

  it('says what a beat strategy undercuts by, and when a rule is off', () => {
    expect(strategySettings('beat_pct', PARAMS)[0]).toEqual(['Aims at', '5% below the competitor’s price for our pack size'])
    expect(strategySettings('beat_abs', PARAMS)[0]).toEqual(['Aims at', '$0.25 below the competitor’s price for our pack size'])
    const loose = strategySettings('match', { ...PARAMS, allowed_endings: [], allow_increase: false, eligible_match_types: ['exact'] })
    expect(loose).toContainEqual(['Price endings', 'Any'])
    expect(loose).toContainEqual(['Raises', 'Not allowed'])
    expect(loose).toContainEqual(['Acts on', 'Same item'])
    expect(strategySettings('match', { ...PARAMS, allowed_endings: [5] })).toContainEqual(['Price endings', '.05, when one lies within $0.05 or 3% of the price aimed at, whichever is larger, and so near it that the next run would leave the price alone'])
  })

  it('says how a price stands apart from the other pack sizes of the product', () => {
    expect(outlierText({ direction: 'above', siblings: 2, holds: true, nearest_price_cents: 1_899, nearest_pack_count: 16 })).toBe(
      'A cell costs more here than in each of the 2 other pack sizes of the product near it; the nearest is the 16-pack at $18.99. Enough of them agree for this price to move none of ours.',
    )
    expect(outlierText({ direction: 'below', siblings: 1, holds: false, nearest_price_cents: 499, nearest_pack_count: 1 })).toBe(
      'A cell costs less here than in the 1 other pack size of the product near it; the nearest is the single at $4.99. Too few pack sizes agree to hold a price on, so it is only noted.',
    )
  })
})
