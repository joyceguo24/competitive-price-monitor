import { describe, expect, it } from 'vitest'
import { summarizeComparisons, type KpiRow } from './kpis'

const row = (overrides: Partial<KpiRow>): KpiRow => ({
  position: 'not_comparable',
  exclusionReason: null,
  matchType: 'exact',
  matchStatus: 'auto_accepted',
  selfPriceCents: null,
  competitorEquivPriceCents: null,
  weeklyUnits: null,
  flags: [],
  ...overrides,
})

/**
 * Ten of our products, worked by hand (design doc, P0.7 exit).
 *
 *  #  match        status    ours    theirs  position  units  counted
 *  1  exact        rule      18.98   17.97   pricier    20    yes
 *  2  exact        person    15.00   17.97   cheaper    10    yes
 *  3  exact        rule      18.00   17.97   parity      -    yes (no volume: left out of the weighted index)
 *  4  equivalent   person     9.99   10.99   cheaper    40    yes
 *  5  equivalent   rule      25.00   20.00   pricier     5    yes
 *  6  comparable   rule       7.00    8.00   cheaper    12    no: a similar product
 *  7  equivalent   person    12.00    9.00   pricier     8    no: packs too far apart
 *  8  none                    6.00      -    -           3    no: no match
 *  9  exact        rule      11.00      -    -           7    no: their price is stale
 * 10  exact        person       -     5.00   -           -    no: we have no price
 */
const TEN_ROWS: readonly KpiRow[] = [
  row({ position: 'pricier', selfPriceCents: 1_898, competitorEquivPriceCents: 1_797, weeklyUnits: 20, flags: ['competitor_promo'] }),
  row({ position: 'cheaper', matchStatus: 'approved', selfPriceCents: 1_500, competitorEquivPriceCents: 1_797, weeklyUnits: 10 }),
  row({ position: 'parity', selfPriceCents: 1_800, competitorEquivPriceCents: 1_797 }),
  row({ position: 'cheaper', matchType: 'equivalent', matchStatus: 'approved', selfPriceCents: 999, competitorEquivPriceCents: 1_099, weeklyUnits: 40, flags: ['competitor_stock_unknown', 'competitor_promo'] }),
  row({ position: 'pricier', matchType: 'equivalent', selfPriceCents: 2_500, competitorEquivPriceCents: 2_000, weeklyUnits: 5 }),
  row({ position: 'cheaper', matchType: 'comparable', exclusionReason: 'comparable_only', selfPriceCents: 700, competitorEquivPriceCents: 800, weeklyUnits: 12 }),
  row({ position: 'pricier', matchType: 'equivalent', matchStatus: 'approved', exclusionReason: 'pack_ratio_out_of_bounds', selfPriceCents: 1_200, competitorEquivPriceCents: 900, weeklyUnits: 8 }),
  row({ matchType: null, matchStatus: null, exclusionReason: 'no_match', selfPriceCents: 600, weeklyUnits: 3 }),
  row({ exclusionReason: 'competitor_price_stale', selfPriceCents: 1_100, weeklyUnits: 7 }),
  row({ matchStatus: 'approved', exclusionReason: 'self_price_missing', competitorEquivPriceCents: 500 }),
]

describe('summarizeComparisons: the ten-row fixture', () => {
  const kpis = summarizeComparisons(TEN_ROWS)

  it('counts the population: same item or another pack size, both prices usable, packs within bounds', () => {
    expect(kpis.inScopeProducts).toBe(10)
    expect(kpis.population.products).toBe(5)
    // 5 of 10, and 6 of 10 with the similar product.
    expect(kpis.coverageBps).toBe(5_000)
    expect(kpis.withComparable).toBe(6)
    expect(kpis.coverageWithComparableBps).toBe(6_000)
  })

  it('computes the price index as a ratio of sums', () => {
    // Ours: 18.98 + 15.00 + 18.00 + 9.99 + 25.00 = 86.97. Theirs: 17.97 x 3 + 10.99 + 20.00 = 84.90. 86.97 ÷ 84.90 = 1.02438.
    expect(kpis.population.priceIndexBps).toBe(10_244)
  })

  it('weights the price index by weekly units, over the products that have a volume', () => {
    // Ours: 20 x 18.98 + 10 x 15.00 + 40 x 9.99 + 5 x 25.00 = 1,054.20. Theirs: 20 x 17.97 + 10 x 17.97 + 40 x 10.99 + 5 x 20.00 = 1,078.70. 0.97729.
    expect(kpis.population.weightedPriceIndexBps).toBe(9_773)
    expect(kpis.population.weightedProducts).toBe(4)
  })

  it('reports the win rate and parity separately', () => {
    expect(kpis.population).toMatchObject({ cheaper: 2, parity: 1, pricier: 2, winRateBps: 4_000, parityRateBps: 2_000 })
  })

  it('reports the same-item matches on their own beside every figure', () => {
    // Rows 1 to 3. Ours 51.98 ÷ theirs 53.91 = 0.96420. Weighted, rows 1 and 2: 529.60 ÷ 539.10 = 0.98238.
    expect(kpis.sameItem).toEqual({ products: 3, cheaper: 1, parity: 1, pricier: 1, winRateBps: 3_333, parityRateBps: 3_333, priceIndexBps: 9_642, weightedPriceIndexBps: 9_824, weightedProducts: 2 })
  })

  it('counts the matches by kind and by who accepted them', () => {
    expect(kpis.matchTypes).toEqual({ exact: 5, equivalent: 3, comparable: 1, none: 1 })
    expect(kpis.matchStatuses).toEqual({ auto_accepted: 5, approved: 4 })
  })

  it('counts every product left out, by reason', () => {
    expect(kpis.excluded).toEqual({ comparable_only: 1, pack_ratio_out_of_bounds: 1, no_match: 1, competitor_price_stale: 1, self_price_missing: 1 })
  })

  it('counts the flags within the population', () => {
    expect(kpis.flags).toEqual({ competitor_promo: 2, competitor_stock_unknown: 1 })
  })
})

describe('summarizeComparisons: nothing to divide by', () => {
  it('reports no rate and no index for no products at all', () => {
    expect(summarizeComparisons([])).toEqual({
      inScopeProducts: 0,
      population: { products: 0, cheaper: 0, parity: 0, pricier: 0, winRateBps: null, parityRateBps: null, priceIndexBps: null, weightedPriceIndexBps: null, weightedProducts: 0 },
      sameItem: { products: 0, cheaper: 0, parity: 0, pricier: 0, winRateBps: null, parityRateBps: null, priceIndexBps: null, weightedPriceIndexBps: null, weightedProducts: 0 },
      coverageBps: null,
      withComparable: 0,
      coverageWithComparableBps: null,
      matchTypes: { exact: 0, equivalent: 0, comparable: 0, none: 0 },
      matchStatuses: { auto_accepted: 0, approved: 0 },
      excluded: {},
      flags: {},
    })
  })

  it('reports coverage of zero, and no index, when nothing could be compared', () => {
    const kpis = summarizeComparisons([row({ matchType: null, matchStatus: null, exclusionReason: 'no_match' })])
    expect(kpis).toMatchObject({ inScopeProducts: 1, coverageBps: 0, coverageWithComparableBps: 0, population: { products: 0, priceIndexBps: null, winRateBps: null } })
  })

  it('leaves a product selling nothing out of the weighted index', () => {
    const kpis = summarizeComparisons([row({ position: 'cheaper', selfPriceCents: 900, competitorEquivPriceCents: 1_000, weeklyUnits: 0 })])
    expect(kpis.population).toMatchObject({ priceIndexBps: 9_000, weightedPriceIndexBps: null, weightedProducts: 0 })
  })
})
