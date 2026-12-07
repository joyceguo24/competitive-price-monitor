import { describe, expect, it } from 'vitest'
import { judgeEligibility, type PricedComparison } from './eligibility'
import { draftRecommendation } from './recommendation'
import type { StrategyParams } from './strategy-params'
import type { Strategy } from './types'

/** The widest settings Phase 0 has used: another pack size may move a price, and a price in doubt does too. Each rule is then tested on its own. */
const PARAMS: StrategyParams = {
  schema_version: 1,
  beat_bps: 0,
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
  hold_price_in_doubt: false,
}
/** The seeded Phase 0 settings: the same item alone moves a price, and a competitor price in doubt holds ours. */
const SEEDED: StrategyParams = { ...PARAMS, eligible_match_types: ['exact'], hold_price_in_doubt: true }
/** The two doubts about one competitor price, neither enough alone to stop it. */
const IN_DOUBT = ['competitor_stock_unknown', 'price_outlier'] as const
const MATCH: Strategy = { type: 'match', params: PARAMS }

const compared = (overrides: Partial<PricedComparison> = {}): PricedComparison => ({
  matchId: 50,
  matchType: 'exact',
  matchStatus: 'auto_accepted',
  matchConfidence: 0.97,
  packRatioBps: 10_000,
  competitorEquivPriceCents: 1_899,
  position: 'pricier',
  flags: [],
  isOutlierHeld: false,
  ...overrides,
})

describe('judgeEligibility', () => {
  it('lets a same-item match move the price', () => {
    expect(judgeEligibility(compared(), PARAMS)).toEqual({ competitorEquivCents: 1_899, ineligibleReason: null, flags: [] })
  })

  it('lets another pack size move the price and says so', () => {
    expect(judgeEligibility(compared({ matchType: 'equivalent', packRatioBps: 20_000 }), PARAMS)).toEqual({ competitorEquivCents: 1_899, ineligibleReason: null, flags: ['other_pack_match'] })
  })

  it.each([
    ['no_comparison', null],
    ['no_match', compared({ matchId: null, matchType: null, matchStatus: null, matchConfidence: null, packRatioBps: null, competitorEquivPriceCents: null, position: 'not_comparable' })],
    ['not_comparable', compared({ competitorEquivPriceCents: null, position: 'not_comparable' })],
    ['not_comparable', compared({ position: 'not_comparable' })],
    ['match_type_not_allowed', compared({ matchType: 'comparable' })],
    ['low_confidence', compared({ matchConfidence: 0.8 })],
    ['pack_ratio_out_of_bounds', compared({ matchType: 'equivalent', packRatioBps: 45_000 })],
    ['pack_ratio_out_of_bounds', compared({ matchType: 'equivalent', packRatioBps: 4_999 })],
    ['pack_ratio_out_of_bounds', compared({ packRatioBps: null })],
    ['competitor_out_of_stock', compared({ flags: ['competitor_out_of_stock'] })],
    ['competitor_price_outlier', compared({ flags: ['price_outlier'], isOutlierHeld: true })],
  ] as const)('holds for %s', (reason, comparison) => {
    expect(judgeEligibility(comparison, PARAMS)).toEqual({ competitorEquivCents: null, ineligibleReason: reason, flags: [] })
  })

  it('names the first rule that fails', () => {
    expect(judgeEligibility(compared({ matchType: 'comparable', matchConfidence: 0.1, flags: ['competitor_out_of_stock'] }), PARAMS).ineligibleReason).toBe('match_type_not_allowed')
    expect(judgeEligibility(compared({ matchConfidence: 0.1, flags: ['competitor_out_of_stock'] }), PARAMS).ineligibleReason).toBe('low_confidence')
  })

  it("counts a person's approval whatever confidence is stored", () => {
    expect(judgeEligibility(compared({ matchStatus: 'approved', matchConfidence: 0 }), PARAMS).ineligibleReason).toBeNull()
  })

  it('follows the strategy: one that allows only the same item holds for another pack size', () => {
    expect(judgeEligibility(compared({ matchType: 'equivalent' }), SEEDED).ineligibleReason).toBe('match_type_not_allowed')
    expect(judgeEligibility(compared(), SEEDED)).toEqual({ competitorEquivCents: 1_899, ineligibleReason: null, flags: [] })
    expect(judgeEligibility(compared({ matchType: 'comparable' }), { ...PARAMS, eligible_match_types: ['comparable'] })).toEqual({ competitorEquivCents: 1_899, ineligibleReason: null, flags: ['similar_product_match'] })
  })

  it('holds a price in doubt when the strategy says so: apart from one nearby pack size, and its stock not shown', () => {
    expect(judgeEligibility(compared({ flags: [...IN_DOUBT] }), SEEDED)).toEqual({ competitorEquivCents: null, ineligibleReason: 'competitor_price_in_doubt', flags: [] })
    expect(judgeEligibility(compared({ flags: ['competitor_promo', 'self_promo', ...IN_DOUBT] }), SEEDED)).toEqual({ competitorEquivCents: null, ineligibleReason: 'competitor_price_in_doubt', flags: ['self_promo'] })
  })

  it('lets one doubt alone move the price, marked', () => {
    expect(judgeEligibility(compared({ flags: ['price_outlier'] }), SEEDED)).toEqual({ competitorEquivCents: 1_899, ineligibleReason: null, flags: ['price_outlier'] })
    expect(judgeEligibility(compared({ flags: ['competitor_stock_unknown'] }), SEEDED)).toEqual({ competitorEquivCents: 1_899, ineligibleReason: null, flags: ['competitor_stock_unknown'] })
    // A promotion says nothing against the price itself.
    expect(judgeEligibility(compared({ flags: ['competitor_promo', 'price_outlier'] }), SEEDED).ineligibleReason).toBeNull()
  })

  it('names the stronger finding before the doubt: out of stock, then a price two or more pack sizes stand against', () => {
    expect(judgeEligibility(compared({ flags: ['competitor_out_of_stock', 'price_outlier'] }), SEEDED).ineligibleReason).toBe('competitor_out_of_stock')
    expect(judgeEligibility(compared({ flags: [...IN_DOUBT], isOutlierHeld: true }), SEEDED).ineligibleReason).toBe('competitor_price_outlier')
  })

  it('holds another pack size for being one, whatever is in doubt about its price', () => {
    expect(judgeEligibility(compared({ matchType: 'equivalent', flags: [...IN_DOUBT] }), SEEDED).ineligibleReason).toBe('match_type_not_allowed')
    // Under a strategy that acts on another pack size, the doubt is what holds it.
    expect(judgeEligibility(compared({ matchType: 'equivalent', flags: [...IN_DOUBT] }), { ...PARAMS, hold_price_in_doubt: true }).ineligibleReason).toBe('competitor_price_in_doubt')
  })

  it('with that hold off, lets a promotion, unknown stock and a suspected outlier move the price, each marked', () => {
    const comparison = compared({ flags: ['competitor_promo', 'competitor_stock_unknown', 'price_outlier'] })
    expect(judgeEligibility(comparison, PARAMS)).toEqual({ competitorEquivCents: 1_899, ineligibleReason: null, flags: ['competitor_promo', 'competitor_stock_unknown', 'price_outlier'] })
  })

  it('always says when our own price is a promotion', () => {
    expect(judgeEligibility(compared({ flags: ['self_promo'] }), PARAMS).flags).toEqual(['self_promo'])
    expect(judgeEligibility(compared({ matchType: 'comparable', flags: ['self_promo', 'competitor_promo'] }), PARAMS)).toEqual({ competitorEquivCents: null, ineligibleReason: 'match_type_not_allowed', flags: ['self_promo'] })
  })
})

describe('draftRecommendation', () => {
  const base = { currentPriceCents: 2_198, unitCostCents: 1_200, weeklyUnits: 10, strategy: MATCH }

  it('recommends a price with its margins and the weekly effect at unchanged volume', () => {
    const comparison = compared()
    expect(draftRecommendation({ ...base, comparisons: [comparison] })).toEqual({
      comparison,
      draft: {
        currentPriceCents: 2_198,
        targetPriceCents: 1_899,
        recommendedPriceCents: 1_899,
        action: 'decrease',
        reasonCode: 'match_competitor',
        steps: [],
        flags: [],
        floorPriceCents: 1_412,
        unitCostCents: 1_200,
        // (21.98 - 12.00) ÷ 21.98 and (18.99 - 12.00) ÷ 18.99.
        marginBeforeBps: 4_540,
        marginAfterBps: 3_681,
        // (18.99 - 21.98) x 10 units.
        estWeeklyMarginDeltaCents: -2_990,
      },
    })
  })

  it('holds with the reason no comparison may move the price, at no change', () => {
    const comparison = compared({ flags: ['competitor_out_of_stock', 'self_promo'] })
    const { draft } = draftRecommendation({ ...base, comparisons: [comparison] })
    expect(draft).toMatchObject({ action: 'hold', reasonCode: 'competitor_out_of_stock', targetPriceCents: null, recommendedPriceCents: 2_198, marginBeforeBps: 4_540, marginAfterBps: 4_540, estWeeklyMarginDeltaCents: 0, flags: ['self_promo'] })
  })

  it('puts what the engine notes before what the comparison carries', () => {
    // Cost $4.00: the floor is $4.71, which has no allowed ending within reach.
    const { draft } = draftRecommendation({ comparisons: [compared({ competitorEquivPriceCents: 425, flags: ['competitor_promo'] })], currentPriceCents: 499, unitCostCents: 400, weeklyUnits: 3, strategy: MATCH })
    expect(draft).toMatchObject({ recommendedPriceCents: 471, steps: [{ code: 'margin_floor', beforeCents: 425, afterCents: 471 }], flags: ['ending_skipped', 'competitor_promo'], estWeeklyMarginDeltaCents: -84 })
  })

  it('corrects a price below its floor with no usable comparison, and still names the comparison row', () => {
    const comparison = compared({ matchId: null, matchType: null, matchStatus: null, matchConfidence: null, packRatioBps: null, competitorEquivPriceCents: null, position: 'not_comparable' })
    const result = draftRecommendation({ comparisons: [comparison], currentPriceCents: 450, unitCostCents: 400, weeklyUnits: 6, strategy: MATCH })
    expect(result.comparison).toBe(comparison)
    expect(result.draft).toMatchObject({ action: 'increase', reasonCode: 'floor_correction', recommendedPriceCents: 471, flags: ['below_floor_now', 'ending_skipped'], marginBeforeBps: 1_111, marginAfterBps: 1_507, estWeeklyMarginDeltaCents: 126 })
  })

  it('reports no margin without a cost row and nothing at all without a price', () => {
    expect(draftRecommendation({ ...base, unitCostCents: null, weeklyUnits: null, comparisons: [compared()] }).draft).toMatchObject({ action: 'hold', reasonCode: 'no_cost', marginBeforeBps: null, marginAfterBps: null, estWeeklyMarginDeltaCents: null, floorPriceCents: null })
    expect(draftRecommendation({ ...base, currentPriceCents: null, comparisons: [compared()] }).draft).toMatchObject({ action: 'hold', reasonCode: 'no_current_price', recommendedPriceCents: null, marginBeforeBps: null, marginAfterBps: null, estWeeklyMarginDeltaCents: null })
  })

  it('holds on a competitor price in doubt at no change, and still raises a price that is below its floor', () => {
    const seeded: Strategy = { type: 'match', params: SEEDED }
    const doubted = compared({ flags: [...IN_DOUBT] })
    expect(draftRecommendation({ ...base, strategy: seeded, comparisons: [doubted] }).draft).toMatchObject({ action: 'hold', reasonCode: 'competitor_price_in_doubt', targetPriceCents: null, recommendedPriceCents: 2_198, estWeeklyMarginDeltaCents: 0, flags: [] })
    // Cost $20.00 puts the floor at $23.53, above the price: the doubt stops the cut, never the correction.
    expect(draftRecommendation({ ...base, unitCostCents: 2_000, strategy: seeded, comparisons: [doubted] }).draft).toMatchObject({ action: 'increase', reasonCode: 'floor_correction', targetPriceCents: 2_353 })
    // The same comparison under a strategy without the hold is a cut, with both doubts noted.
    expect(draftRecommendation({ ...base, comparisons: [doubted] }).draft).toMatchObject({ action: 'decrease', reasonCode: 'match_competitor', flags: ['competitor_stock_unknown', 'price_outlier'] })
  })

  it('holds a product the compare step never saw', () => {
    expect(draftRecommendation({ ...base, comparisons: [] })).toMatchObject({ comparison: null, draft: { action: 'hold', reasonCode: 'no_comparison', recommendedPriceCents: 2_198 } })
  })

  it('with several competitors, follows the lowest price that may move ours', () => {
    const dear = compared({ matchId: 1, competitorEquivPriceCents: 2_099 })
    const cheap = compared({ matchId: 2, competitorEquivPriceCents: 1_899 })
    const cheapest = compared({ matchId: 3, competitorEquivPriceCents: 1_500, flags: ['competitor_out_of_stock'] })
    const result = draftRecommendation({ ...base, comparisons: [dear, cheapest, cheap] })
    expect(result.comparison).toBe(cheap)
    expect(result.draft).toMatchObject({ targetPriceCents: 1_899, action: 'decrease' })
  })

  it('with several competitors and none that may move the price, gives the reason of the first', () => {
    const first = compared({ matchId: 1, flags: ['competitor_out_of_stock'] })
    const second = compared({ matchId: 2, matchType: 'comparable' })
    const result = draftRecommendation({ ...base, comparisons: [first, second] })
    expect(result.comparison).toBe(first)
    expect(result.draft.reasonCode).toBe('competitor_out_of_stock')
  })
})
