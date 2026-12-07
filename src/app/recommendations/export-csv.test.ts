import { describe, expect, it } from 'vitest'
import { parseCsv } from '@/core/csv/csv'
import type { ComparisonRow } from '@/db/queries/comparison-list'
import type { RecommendationExport, RecommendationRow } from '@/db/queries/recommendation-list'
import { EXPORT_COLUMNS, exportFileName, recommendationsCsv } from './export-csv'

const AS_OF = Date.UTC(2026, 10, 25, 17, 14, 30)
const RUN = { id: 3, asOf: AS_OF, simulatedProducts: 2 }

const row = (overrides: Partial<RecommendationRow> = {}): RecommendationRow => ({
  id: 1,
  runId: 3,
  strategyConfigId: 1,
  comparisonId: 11,
  product: { id: 5, title: 'Energizer MAX AA (4-Pack)', externalId: 'SIM-1001', url: 'https://lowes.invalid/pd/SIM-1001', packCount: 4, isSimulated: true },
  currentPriceCents: 1_000,
  competitorEquivPriceCents: 900,
  matchType: 'equivalent',
  targetPriceCents: 900,
  recommendedPriceCents: 899,
  action: 'decrease',
  reasonCode: 'match_competitor',
  status: 'proposed',
  unitCostCents: 600,
  marginBeforeBps: 4_000,
  marginAfterBps: 3_326,
  estWeeklyMarginDeltaCents: -1_010,
  constraints: { schema_version: 1, steps: [{ code: 'price_ending', before_cents: 900, after_cents: 899 }], flags: ['competitor_promo', 'other_pack_match'], floor_price_cents: 706 },
  ...overrides,
})

const comparison = (overrides: Partial<ComparisonRow> = {}): ComparisonRow => ({
  id: 11,
  runId: 3,
  product: row().product,
  competitorName: 'The Home Depot',
  match: { id: 21, type: 'equivalent', status: 'auto_accepted', confidence: 0.97, packRatioBps: 20_000 },
  target: { id: 9, title: 'Energizer MAX AA Batteries, "8 Pack"', externalId: '100001', url: 'https://www.homedepot.com/p/100001', packCount: 8, isSimulated: false },
  selfPriceCents: 1_000,
  competitorPriceCents: 1_800,
  competitorEquivPriceCents: 900,
  gapCents: 100,
  gapBps: 1_111,
  position: 'pricier',
  exclusionReason: null,
  details: null,
  ours: null,
  theirs: null,
  ...overrides,
})

const exported = (rows: RecommendationExport['rows']): RecommendationExport => ({ rows, isCutShort: false })
const read = (text: string): readonly (readonly string[])[] => {
  const parsed = parseCsv(text)
  if (!parsed.ok) throw new Error(parsed.code)
  return parsed.records.map((record) => record.fields)
}

describe('recommendations CSV export', () => {
  it('writes one line a recommendation under a header, with money as plain decimals', () => {
    const text = recommendationsCsv(RUN, 'Match', exported([{ recommendation: row(), comparison: comparison(), weeklyUnits: 10 }]))

    const [header, line, ...rest] = read(text)
    expect(rest).toEqual([])
    expect(header).toEqual([...EXPORT_COLUMNS])
    expect(Object.fromEntries(EXPORT_COLUMNS.map((column, index) => [column, line?.[index]]))).toEqual({
      data_basis: 'simulated price and simulated cost',
      run_id: '3',
      prices_as_of: '2026-11-25T17:14:30.000Z',
      strategy: 'Match',
      item_number: 'SIM-1001',
      product: 'Energizer MAX AA (4-Pack)',
      pack_count: '4',
      current_price: '10.00',
      competitor: 'The Home Depot',
      competitor_item_number: '100001',
      competitor_product: 'Energizer MAX AA Batteries, "8 Pack"',
      competitor_pack_count: '8',
      match_type: 'equivalent',
      competitor_price: '18.00',
      competitor_price_for_our_pack: '9.00',
      target_price: '9.00',
      recommended_price: '8.99',
      price_change: '-1.01',
      action: 'decrease',
      reason_code: 'match_competitor',
      reason: 'Matches the competitor',
      constraints_applied: 'price_ending 9.00>8.99',
      notes: 'competitor_promo; other_pack_match',
      unit_cost_simulated: '6.00',
      margin_before_pct_simulated: '40.00',
      margin_after_pct_simulated: '33.26',
      weekly_units_simulated: '10',
      weekly_margin_change_simulated: '-10.10',
      status: 'proposed',
    })
  })

  it('leaves blank what a hold without a match, a price or a cost does not have', () => {
    const hold = row({
      product: { ...row().product, isSimulated: false, packCount: null },
      comparisonId: null,
      currentPriceCents: null,
      competitorEquivPriceCents: null,
      matchType: null,
      targetPriceCents: null,
      recommendedPriceCents: null,
      action: 'hold',
      reasonCode: 'no_current_price',
      unitCostCents: null,
      marginBeforeBps: null,
      marginAfterBps: null,
      estWeeklyMarginDeltaCents: null,
      constraints: null,
    })

    const [, line] = read(recommendationsCsv(RUN, 'Match', exported([{ recommendation: hold, comparison: null, weeklyUnits: null }])))

    const cells = Object.fromEntries(EXPORT_COLUMNS.map((column, index) => [column, line?.[index]]))
    expect(cells).toMatchObject({ data_basis: 'recorded price and simulated cost', pack_count: '', current_price: '', competitor: '', competitor_product: '', match_type: '', recommended_price: '', price_change: '', action: 'hold', reason: 'We have no usable price', constraints_applied: '', notes: '', unit_cost_simulated: '', weekly_units_simulated: '' })
  })

  it('says of a hold which kind of match the strategy does not act on', () => {
    const held = row({ action: 'hold', reasonCode: 'match_type_not_allowed', targetPriceCents: null, recommendedPriceCents: 1_000, estWeeklyMarginDeltaCents: 0, constraints: { schema_version: 1, steps: [], flags: [], floor_price_cents: 706 } })

    const [, line] = read(recommendationsCsv(RUN, 'Match', exported([{ recommendation: held, comparison: comparison(), weeklyUnits: 10 }])))

    const cells = Object.fromEntries(EXPORT_COLUMNS.map((column, index) => [column, line?.[index]]))
    // The comparison is still written out: the other pack is compared and shown, and moves no price.
    expect(cells).toMatchObject({ match_type: 'equivalent', competitor_price_for_our_pack: '9.00', target_price: '', recommended_price: '10.00', price_change: '0.00', action: 'hold', reason_code: 'match_type_not_allowed', reason: 'Matched only in another pack size, which this strategy does not act on', weekly_margin_change_simulated: '0.00' })
  })

  it('leaves the weekly units blank when the units on file no longer give the stored weekly figure', () => {
    const unitsOf = (recommendation: RecommendationRow, weeklyUnits: number | null): readonly [string | undefined, string | undefined] => {
      const [, line] = read(recommendationsCsv(RUN, 'Match', exported([{ recommendation, comparison: comparison(), weeklyUnits }])))
      return [line?.[EXPORT_COLUMNS.indexOf('weekly_units_simulated')], line?.[EXPORT_COLUMNS.indexOf('weekly_margin_change_simulated')]]
    }
    // The cost file was edited after the run: 10 packs a week became 25, and -$1.01 on 25 packs is not -$10.10.
    expect(unitsOf(row(), 25)).toEqual(['', '-10.10'])
    expect(unitsOf(row(), 10)).toEqual(['10', '-10.10'])
    // A hold moves no price: any volume gives its figure of zero.
    expect(unitsOf(row({ action: 'hold', recommendedPriceCents: 1_000, estWeeklyMarginDeltaCents: 0 }), 25)).toEqual(['25', '0.00'])
    // No figure was worked out when the run priced the product, so the units on file now were not used for one.
    expect(unitsOf(row({ unitCostCents: null, estWeeklyMarginDeltaCents: null }), 25)).toEqual(['', ''])
  })

  it('writes a title that a spreadsheet would run as a formula as text', () => {
    const risky = row({ product: { ...row().product, title: '=HYPERLINK("http://example.invalid","AA")' } })

    const text = recommendationsCsv(RUN, '@Match', exported([{ recommendation: risky, comparison: null, weeklyUnits: null }]))

    expect(text).toContain(`"'=HYPERLINK(""http://example.invalid"",""AA"")"`)
    expect(text).toContain(`'@Match`)
  })

  it('writes a header alone for a run with no recommendation', () => {
    expect(read(recommendationsCsv(RUN, 'Match', exported([])))).toEqual([[...EXPORT_COLUMNS]])
  })

  it('names the file after the run and the strategy, and says what in it is simulated', () => {
    expect(exportFileName(RUN, 'Beat by 5%')).toBe('recommendations-run-3-beat-by-5-simulated-prices-and-costs.csv')
    expect(exportFileName({ ...RUN, simulatedProducts: 0 }, 'Match')).toBe('recommendations-run-3-match-simulated-costs.csv')
    expect(exportFileName(RUN, '"; rm -rf /\r\n')).toBe('recommendations-run-3-rm-rf-simulated-prices-and-costs.csv')
    expect(exportFileName(RUN, '%%%')).toBe('recommendations-run-3-strategy-simulated-prices-and-costs.csv')
  })
})
