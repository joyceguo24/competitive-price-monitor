import { describe, expect, it } from 'vitest'
import type { StrategyParams } from '@/core/pricing/strategy-params'
import type { StoredComparisonDetails } from '@/db/pricing-json'
import { changeText, competitorNotes, outcomeText, outlierText, sourceText, strategySettings, weeklyEffectText } from './derivation-text'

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
  hold_price_in_doubt: true,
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
      ['A competitor price in doubt', 'Holds ours: one that stands apart from another pack size of the product while its stock is not shown'],
    ])
  })

  it('says what a beat strategy undercuts by, and when a rule is off', () => {
    expect(strategySettings('beat_pct', PARAMS)[0]).toEqual(['Aims at', '5% below the competitor’s price for our pack size'])
    expect(strategySettings('beat_abs', PARAMS)[0]).toEqual(['Aims at', '$0.25 below the competitor’s price for our pack size'])
    const loose = strategySettings('match', { ...PARAMS, allowed_endings: [], allow_increase: false, eligible_match_types: ['exact'], hold_price_in_doubt: false })
    expect(loose).toContainEqual(['Price endings', 'Any'])
    expect(loose).toContainEqual(['Raises', 'Not allowed'])
    expect(loose).toContainEqual(['Acts on', 'Same item'])
    expect(loose).toContainEqual(['A competitor price in doubt', 'Moves ours, with a note'])
    expect(strategySettings('match', { ...PARAMS, allowed_endings: [5] })).toContainEqual(['Price endings', '.05, when one lies within $0.05 or 3% of the price aimed at, whichever is larger, and so near it that the next run would leave the price alone'])
  })

  it('says how a price stands apart from the other pack sizes of the product', () => {
    expect(outlierText({ direction: 'above', siblings: 2, holds: true, nearest_price_cents: 1_899, nearest_pack_count: 16 }, 'cell')).toBe(
      'A cell costs more here than in each of the 2 other pack sizes of the product near it; the nearest is the 16-pack at $18.99. Enough of them agree for this price to move none of ours.',
    )
    expect(outlierText({ direction: 'below', siblings: 1, holds: false, nearest_price_cents: 499, nearest_pack_count: 1 }, 'cell')).toBe(
      'A cell costs less here than in the 1 other pack size of the product near it; the nearest is the single at $4.99. Too few pack sizes agree to hold a price on, so it is only noted.',
    )
  })

  it('speaks of the unit of the run’s category, with its article', () => {
    const apart = { direction: 'above', siblings: 1, holds: false, nearest_price_cents: 1_299, nearest_pack_count: 40 } as const
    expect(outlierText(apart, 'bag')).toMatch(/^A bag costs more here than in the 1 other pack size/)
    expect(outlierText(apart, 'item')).toMatch(/^An item costs more here/)
    const details: StoredComparisonDetails = { schema_version: 1, flags: [], competitor_availability: 'in_stock', competitor_regular_price_cents: null, outlier: apart, accepted_matches: 1 }
    expect(competitorNotes({ competitorName: 'The Home Depot', exclusionReason: null, details }, 'match_competitor', 'bulb')).toEqual([
      expect.stringMatching(/^A bulb costs more here/),
    ])
  })

  it('says so when a price too few pack sizes stand against holds ours all the same, as one of two doubts', () => {
    expect(outlierText({ direction: 'below', siblings: 1, holds: false, nearest_price_cents: 499, nearest_pack_count: 1 }, 'cell', true)).toBe(
      'A cell costs less here than in the 1 other pack size of the product near it; the nearest is the single at $4.99. Too few pack sizes agree to hold a price on that alone. The competitor’s stock is not shown either, and on the two doubts together this strategy holds our price.',
    )
    // Enough pack sizes hold a price by themselves, and the reason given is theirs.
    expect(outlierText({ direction: 'above', siblings: 2, holds: true, nearest_price_cents: 1_899, nearest_pack_count: 16 }, 'cell', true)).toMatch(/Enough of them agree for this price to move none of ours\.$/)
  })

  describe('competitorNotes', () => {
    const DETAILS: StoredComparisonDetails = { schema_version: 1, flags: [], competitor_availability: 'in_stock', competitor_regular_price_cents: null, outlier: null, accepted_matches: 1 }
    const APART: StoredComparisonDetails['outlier'] = { direction: 'below', siblings: 1, holds: false, nearest_price_cents: 1_487, nearest_pack_count: 4 }
    const row = (overrides: Partial<Parameters<typeof competitorNotes>[0]> = {}) => ({ competitorName: 'The Home Depot', exclusionReason: null, details: DETAILS, ...overrides })

    it('has nothing to add to a plain comparison, or to one whose details cannot be read', () => {
      expect(competitorNotes(row(), 'match_competitor', 'cell')).toEqual([])
      expect(competitorNotes(row({ details: null, exclusionReason: 'comparable_only' }), 'match_type_not_allowed', 'cell')).toEqual([])
    })

    it('says why a row is not counted, and which of several matches was compared', () => {
      expect(competitorNotes(row({ exclusionReason: 'comparable_only', details: { ...DETAILS, accepted_matches: 3 } }), 'match_type_not_allowed', 'cell')).toEqual([
        expect.stringMatching(/^Not counted in the figures: .+\.$/),
        'The product has 3 accepted matches at The Home Depot; this is the one the run compared with.',
      ])
    })

    it('says a price that stands apart is only noted when the price moved, and that it holds ours when the row holds on it', () => {
      const apart = row({ details: { ...DETAILS, flags: ['competitor_stock_unknown', 'price_outlier'], competitor_availability: 'unknown', outlier: APART } })
      expect(competitorNotes(apart, 'match_competitor', 'cell')).toEqual([expect.stringMatching(/so it is only noted\.$/)])
      expect(competitorNotes(apart, 'competitor_price_in_doubt', 'cell')).toEqual([expect.stringMatching(/on the two doubts together this strategy holds our price\.$/)])
    })
  })
})
