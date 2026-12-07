import { describe, expect, it } from 'vitest'
import { recommendPrice } from './engine'
import type { StrategyParams } from './strategy-params'
import type { EngineInput, Strategy } from './types'

/** The seeded Phase 0 settings: 15% floor, 15% a run either way, endings .97 and .99. */
export const PARAMS: StrategyParams = {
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
  hold_price_in_doubt: true,
}

const MATCH: Strategy = { type: 'match', params: PARAMS }
const BEAT_5: Strategy = { type: 'beat_pct', params: { ...PARAMS, beat_bps: 500 } }

const input = (overrides: Partial<EngineInput>): EngineInput => ({
  currentPriceCents: 1_999,
  unitCostCents: 1_000,
  competitorEquivCents: 1_899,
  ineligibleReason: null,
  strategy: MATCH,
  ...overrides,
})

describe('recommendPrice: the strategy target', () => {
  it('matches the competitor', () => {
    const decision = recommendPrice(input({ currentPriceCents: 2_198, unitCostCents: 1_200 }))
    expect(decision).toEqual({ action: 'decrease', reasonCode: 'match_competitor', targetPriceCents: 1_899, recommendedPriceCents: 1_899, floorPriceCents: 1_412, steps: [], flags: [] })
  })

  it('beats the competitor by a percentage and then takes the nearest allowed ending at or below the target', () => {
    // REQUIREMENTS 6.1: 5% below $18.99 is $18.04. $17.99 is the nearest ending below it.
    const decision = recommendPrice(input({ strategy: BEAT_5 }))
    expect(decision).toMatchObject({ action: 'decrease', reasonCode: 'beat_competitor', targetPriceCents: 1_804, recommendedPriceCents: 1_799, flags: [] })
    expect(decision.steps).toEqual([{ code: 'price_ending', beforeCents: 1_804, afterCents: 1_799 }])
  })

  it('beats the competitor by an amount', () => {
    const strategy: Strategy = { type: 'beat_abs', params: { ...PARAMS, beat_cents: 100 } }
    expect(recommendPrice(input({ strategy }))).toMatchObject({ action: 'decrease', reasonCode: 'beat_competitor', targetPriceCents: 1_799, recommendedPriceCents: 1_799 })
  })

  it('never targets less than one cent', () => {
    const strategy: Strategy = { type: 'beat_abs', params: { ...PARAMS, beat_cents: 5_000 } }
    expect(recommendPrice(input({ strategy })).targetPriceCents).toBe(1)
  })

  it('raises a price toward a dearer competitor, and says so', () => {
    const decision = recommendPrice(input({ currentPriceCents: 1_500, unitCostCents: 900, competitorEquivCents: 1_899 }))
    // 15% above $15.00 is $17.25. No allowed ending is close enough to rest on, so the price stops there.
    expect(decision).toMatchObject({ action: 'increase', reasonCode: 'match_competitor', targetPriceCents: 1_899, recommendedPriceCents: 1_725, flags: ['ending_skipped'] })
    expect(decision.steps).toEqual([{ code: 'max_change', beforeCents: 1_899, afterCents: 1_725 }])
  })

  it('takes an allowed ending on the way up when one is close enough', () => {
    // 15% above $17.40 is $20.01: $19.99 is two cents short of it.
    const decision = recommendPrice(input({ currentPriceCents: 1_740, unitCostCents: 900, competitorEquivCents: 2_400 }))
    expect(decision).toMatchObject({ action: 'increase', recommendedPriceCents: 1_999, flags: [] })
    expect(decision.steps).toEqual([
      { code: 'max_change', beforeCents: 2_400, afterCents: 2_001 },
      { code: 'price_ending', beforeCents: 2_001, afterCents: 1_999 },
    ])
  })
})

describe('recommendPrice: the constraints, in order of rank', () => {
  it('stops at the margin floor, which outranks the strategy', () => {
    // Cost $4.00: the floor is $4.71. The competitor is at $4.25.
    const decision = recommendPrice(input({ currentPriceCents: 499, unitCostCents: 400, competitorEquivCents: 425 }))
    expect(decision).toMatchObject({ action: 'decrease', reasonCode: 'match_competitor', targetPriceCents: 425, recommendedPriceCents: 471, floorPriceCents: 471, flags: ['ending_skipped'] })
    expect(decision.steps).toEqual([{ code: 'margin_floor', beforeCents: 425, afterCents: 471 }])
  })

  it('moves at most the largest allowed change in one run', () => {
    const decision = recommendPrice(input({ currentPriceCents: 2_000, unitCostCents: 500, competitorEquivCents: 1_000 }))
    expect(decision).toMatchObject({ action: 'decrease', targetPriceCents: 1_000, recommendedPriceCents: 1_700 })
    expect(decision.steps).toEqual([{ code: 'max_change', beforeCents: 1_000, afterCents: 1_700 }])
  })

  it('skips an ending that is too far from the target, so the price still moves', () => {
    // Design doc 10.3: without the tolerance a $4.99 item with a target of $4.25 would snap to $4.97 and never move.
    const decision = recommendPrice(input({ currentPriceCents: 499, unitCostCents: 200, competitorEquivCents: 425 }))
    expect(decision).toMatchObject({ action: 'decrease', recommendedPriceCents: 425, flags: ['ending_skipped'], steps: [] })
  })

  it('does not take an ending that would leave the price where it was', () => {
    // Design doc 10.4, progress: $9.97 is within tolerance of $9.75, but from $9.99 that is a two-cent move the dead-band would hold for ever.
    expect(recommendPrice(input({ currentPriceCents: 999, unitCostCents: 500, competitorEquivCents: 975 }))).toMatchObject({ action: 'decrease', recommendedPriceCents: 975, flags: ['ending_skipped'] })
    // $9.97 and $9.99 are each within a dead-band of the $9.90 target, and each less than a dead-band from $10.05.
    expect(recommendPrice(input({ currentPriceCents: 1_005, unitCostCents: 500, competitorEquivCents: 990 }))).toMatchObject({ action: 'decrease', recommendedPriceCents: 990, flags: ['ending_skipped'] })
  })

  it('takes an ending only where the next run would hold', () => {
    // $17.99 is 3 cents from $18.02: from $17.99 the target is inside the dead-band, so the price rests there.
    expect(recommendPrice(input({ currentPriceCents: 2_000, competitorEquivCents: 1_802 }))).toMatchObject({ action: 'decrease', recommendedPriceCents: 1_799, flags: [] })
    // $18.97 and $17.99 are each about 50 cents from $18.50: the next run would move on to $18.50 or back to it.
    expect(recommendPrice(input({ currentPriceCents: 2_000, competitorEquivCents: 1_850 }))).toMatchObject({ action: 'decrease', recommendedPriceCents: 1_850, flags: ['ending_skipped'] })
  })

  it('rests after one run: from the recommended price the next run holds', () => {
    for (const competitor of [1_802, 1_850, 1_899, 1_905, 2_150]) {
      const first = recommendPrice(input({ currentPriceCents: 2_000, competitorEquivCents: competitor }))
      expect(recommendPrice(input({ currentPriceCents: first.recommendedPriceCents, competitorEquivCents: competitor }))).toMatchObject({ action: 'hold' })
    }
  })

  it('leaves a price alone that already has an allowed ending at the target', () => {
    expect(recommendPrice(input({ currentPriceCents: 2_199, competitorEquivCents: 1_997 }))).toMatchObject({ recommendedPriceCents: 1_997, steps: [], flags: [] })
  })

  it('applies no ending rule when none is configured', () => {
    const strategy: Strategy = { type: 'match', params: { ...PARAMS, allowed_endings: [] } }
    expect(recommendPrice(input({ strategy, competitorEquivCents: 1_850 }))).toMatchObject({ recommendedPriceCents: 1_850, steps: [], flags: [] })
  })
})

describe('recommendPrice: holds', () => {
  it('holds a price already within the dead-band of its target', () => {
    const decision = recommendPrice(input({ currentPriceCents: 1_899, competitorEquivCents: 1_905 }))
    expect(decision).toEqual({ action: 'hold', reasonCode: 'within_dead_band', targetPriceCents: 1_905, recommendedPriceCents: 1_899, floorPriceCents: 1_177, steps: [], flags: [] })
  })

  it('says so when the largest allowed change is too small to be worth making, and does not call the price close to its target', () => {
    // 15% of $0.30 leaves $0.26: a change of 4 cents, inside the 5-cent dead-band. The target is 20 cents away.
    const decision = recommendPrice(input({ currentPriceCents: 30, unitCostCents: 5, competitorEquivCents: 10 }))
    expect(decision).toMatchObject({ action: 'hold', reasonCode: 'change_limit_too_small', targetPriceCents: 10, recommendedPriceCents: 30 })
    expect(decision.steps).toEqual([{ code: 'max_change', beforeCents: 10, afterCents: 26 }])
    // The same on the way up.
    const raise = recommendPrice(input({ currentPriceCents: 30, unitCostCents: 5, competitorEquivCents: 90 }))
    expect(raise).toMatchObject({ action: 'hold', reasonCode: 'change_limit_too_small', recommendedPriceCents: 30 })
  })

  it('holds by the margin floor when the floor leaves no change worth making', () => {
    // The floor is $9.98, two cents under the price: the competitor's $9.00 cannot be followed.
    const decision = recommendPrice(input({ currentPriceCents: 1_000, unitCostCents: 848, competitorEquivCents: 900 }))
    expect(decision).toMatchObject({ action: 'hold', reasonCode: 'at_margin_floor', floorPriceCents: 998, recommendedPriceCents: 1_000 })
    expect(decision.steps).toEqual([{ code: 'margin_floor', beforeCents: 900, afterCents: 998 }])
  })

  it('holds at the margin floor when the competitor is below it', () => {
    const decision = recommendPrice(input({ currentPriceCents: 471, unitCostCents: 400, competitorEquivCents: 425 }))
    expect(decision).toMatchObject({ action: 'hold', reasonCode: 'at_margin_floor', targetPriceCents: 425, recommendedPriceCents: 471 })
    expect(decision.steps).toEqual([{ code: 'margin_floor', beforeCents: 425, afterCents: 471 }])
  })

  it('holds when the strategy may not raise a price', () => {
    const strategy: Strategy = { type: 'match', params: { ...PARAMS, allow_increase: false } }
    const decision = recommendPrice(input({ strategy, currentPriceCents: 1_500, competitorEquivCents: 1_899 }))
    expect(decision).toMatchObject({ action: 'hold', reasonCode: 'increase_not_allowed', recommendedPriceCents: 1_500 })
    expect(decision.steps).toEqual([{ code: 'no_increase', beforeCents: 1_899, afterCents: 1_500 }])
  })

  it('holds for the reason no comparison may move the price', () => {
    const decision = recommendPrice(input({ competitorEquivCents: null, ineligibleReason: 'competitor_out_of_stock' }))
    expect(decision).toEqual({ action: 'hold', reasonCode: 'competitor_out_of_stock', targetPriceCents: null, recommendedPriceCents: 1_999, floorPriceCents: 1_177, steps: [], flags: [] })
  })

  it('holds without a cost row: the floor cannot be checked', () => {
    expect(recommendPrice(input({ unitCostCents: null }))).toMatchObject({ action: 'hold', reasonCode: 'no_cost', recommendedPriceCents: 1_999, floorPriceCents: null })
    // With no comparison either, the comparison's reason is the one a reader can act on.
    expect(recommendPrice(input({ unitCostCents: null, competitorEquivCents: null, ineligibleReason: 'no_match' }))).toMatchObject({ action: 'hold', reasonCode: 'no_match' })
  })

  it('holds without a current price, and recommends none', () => {
    const decision = recommendPrice(input({ currentPriceCents: null }))
    expect(decision).toEqual({ action: 'hold', reasonCode: 'no_current_price', targetPriceCents: null, recommendedPriceCents: null, floorPriceCents: 1_177, steps: [], flags: [] })
  })
})

describe('recommendPrice: a price below its floor', () => {
  it('is raised to the floor with no match at all', () => {
    const decision = recommendPrice(input({ currentPriceCents: 450, unitCostCents: 400, competitorEquivCents: null, ineligibleReason: 'no_match' }))
    expect(decision).toMatchObject({ action: 'increase', reasonCode: 'floor_correction', targetPriceCents: 471, recommendedPriceCents: 471, floorPriceCents: 471 })
    expect(decision.flags).toContain('below_floor_now')
  })

  it('is raised to the floor even when that is more than the largest allowed change, or the strategy raises nothing', () => {
    const strategy: Strategy = { type: 'match', params: { ...PARAMS, allow_increase: false } }
    // $4.00 to $4.71 is 17.75%.
    for (const chosen of [MATCH, strategy]) {
      const decision = recommendPrice(input({ strategy: chosen, currentPriceCents: 400, unitCostCents: 400, competitorEquivCents: 380 }))
      // The strategy asked for less than the floor allows, so the floor is the reason, not the competitor.
      expect(decision).toMatchObject({ action: 'increase', reasonCode: 'floor_correction', targetPriceCents: 380, recommendedPriceCents: 471 })
      expect(decision.steps).toEqual([{ code: 'margin_floor', beforeCents: 380, afterCents: 471 }])
      expect(decision.flags).toContain('below_floor_now')
    }
  })

  it('is raised to the floor and no further by a strategy that raises nothing, whatever the competitor charges', () => {
    const strategy: Strategy = { type: 'match', params: { ...PARAMS, allow_increase: false } }
    const decision = recommendPrice(input({ strategy, currentPriceCents: 450, unitCostCents: 400, competitorEquivCents: 1_500 }))
    expect(decision).toMatchObject({ action: 'increase', reasonCode: 'floor_correction', targetPriceCents: 1_500, recommendedPriceCents: 471 })
    // The strategy raises nothing, so the target is brought back to the price; the floor then lifts the price past it.
    expect(decision.steps).toEqual([
      { code: 'no_increase', beforeCents: 1_500, afterCents: 450 },
      { code: 'margin_floor', beforeCents: 450, afterCents: 471 },
    ])
  })

  it('names both constraints when the floor lies above everything the change limit allows', () => {
    // $8.00 with a cost of $10.00: the floor is $11.77, and 15% above $8.00 is only $9.20.
    const decision = recommendPrice(input({ currentPriceCents: 800, unitCostCents: 1_000, competitorEquivCents: 3_000 }))
    expect(decision).toMatchObject({ action: 'increase', reasonCode: 'floor_correction', targetPriceCents: 3_000, recommendedPriceCents: 1_177 })
    expect(decision.steps).toEqual([
      { code: 'max_change', beforeCents: 3_000, afterCents: 920 },
      { code: 'margin_floor', beforeCents: 920, afterCents: 1_177 },
    ])
    // The price is the floor itself. There was no room for an ending, so none is reported as passed over.
    expect(decision.flags).toEqual(['below_floor_now'])
  })

  it('names the change limit as overruled when a price with nothing to compare is raised to a floor beyond it', () => {
    // $8.00 with a cost of $10.00 and no match: the price aimed at is the floor itself, $11.77, 47% up where 15% is the limit.
    const decision = recommendPrice(input({ currentPriceCents: 800, unitCostCents: 1_000, competitorEquivCents: null, ineligibleReason: 'no_match' }))
    expect(decision).toMatchObject({ action: 'increase', reasonCode: 'floor_correction', targetPriceCents: 1_177, recommendedPriceCents: 1_177 })
    expect(decision.steps).toEqual([
      { code: 'max_change', beforeCents: 1_177, afterCents: 920 },
      { code: 'margin_floor', beforeCents: 920, afterCents: 1_177 },
    ])
    expect(decision.flags).toEqual(['below_floor_now'])
  })

  it('names the rule against rises as overruled when the floor raises a price all the same', () => {
    const noRises = { ...MATCH, params: { ...MATCH.params, allow_increase: false } }
    const decision = recommendPrice(input({ currentPriceCents: 800, unitCostCents: 1_000, competitorEquivCents: null, ineligibleReason: 'no_match', strategy: noRises }))
    expect(decision).toMatchObject({ action: 'increase', reasonCode: 'floor_correction', recommendedPriceCents: 1_177 })
    expect(decision.steps).toEqual([
      { code: 'no_increase', beforeCents: 1_177, afterCents: 800 },
      { code: 'margin_floor', beforeCents: 800, afterCents: 1_177 },
    ])
  })

  it('names both constraints for a target between the change limit and a floor beyond it', () => {
    // The competitor is at $10.00: above the $9.20 the limit allows, below the $11.77 the floor asks for.
    const decision = recommendPrice(input({ currentPriceCents: 800, unitCostCents: 1_000, competitorEquivCents: 1_000 }))
    expect(decision).toMatchObject({ action: 'increase', reasonCode: 'floor_correction', targetPriceCents: 1_000, recommendedPriceCents: 1_177 })
    expect(decision.steps).toEqual([
      { code: 'max_change', beforeCents: 1_000, afterCents: 920 },
      { code: 'margin_floor', beforeCents: 920, afterCents: 1_177 },
    ])
  })

  it('names the floor alone when the limit was not in the way: a floor within it, or a target the limit never held back', () => {
    // $11.00: the floor of $11.77 is within 15%, so no limit is overruled.
    expect(recommendPrice(input({ currentPriceCents: 1_100, unitCostCents: 1_000, competitorEquivCents: null, ineligibleReason: 'no_match' })).steps).toEqual([])
    // $8.00 with the competitor at $7.00: the limit did not hold the target back, the floor lifted it.
    expect(recommendPrice(input({ currentPriceCents: 800, unitCostCents: 1_000, competitorEquivCents: 700 })).steps).toEqual([{ code: 'margin_floor', beforeCents: 700, afterCents: 1_177 }])
  })

  it('is raised even by less than the dead-band', () => {
    // One cent under the floor.
    const decision = recommendPrice(input({ currentPriceCents: 1_176, unitCostCents: 1_000, competitorEquivCents: 1_176 }))
    expect(decision).toMatchObject({ action: 'increase', recommendedPriceCents: 1_177 })
  })

  it('follows a dearer competitor above the floor, within the largest allowed change', () => {
    const decision = recommendPrice(input({ currentPriceCents: 1_100, unitCostCents: 1_000, competitorEquivCents: 1_500 }))
    // The floor is $11.77; 15% above $11.00 is $12.65; $11.99 and $11.97 are too far below it.
    expect(decision).toMatchObject({ action: 'increase', reasonCode: 'match_competitor', targetPriceCents: 1_500, recommendedPriceCents: 1_265 })
    expect(decision.flags).toEqual(['below_floor_now', 'ending_skipped'])
  })
})
