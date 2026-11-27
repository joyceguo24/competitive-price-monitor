import { describe, expect, it } from 'vitest'
import { compareProduct } from './compare'
import type { AcceptedMatch, CompareSettings, ObservationView, SelfSide } from './types'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = Date.UTC(2026, 10, 27, 12)

const SETTINGS: CompareSettings = {
  asOf: NOW,
  maxAgeMs: 10 * DAY,
  maxPairGapMs: 72 * HOUR,
  parityBps: 100,
  packRatioBps: { min: 5_000, max: 20_000 },
  outlier: { thresholdBps: 3_500, minSiblingsToHold: 2, siblingPackRatioBps: { min: 5_000, max: 20_000 } },
  selfStoreId: null,
  competitorStoreId: '6891',
}

const seen = (overrides: Partial<ObservationView> = {}): ObservationView => ({
  id: 100,
  pipelineRunId: 5,
  observedAt: NOW - HOUR,
  pageKind: 'listing',
  priceCents: 1_797,
  regularPriceCents: null,
  isPromo: false,
  priceStatus: 'ok',
  availability: 'in_stock',
  storeId: '6891',
  ...overrides,
})

/** Our 8-pack at $18.98, typed in at noon two hours ago. */
const ours = (overrides: Partial<SelfSide> = {}, observation: Partial<ObservationView> = {}): SelfSide => ({
  productId: 1,
  packCount: 8,
  observations: [seen({ id: 10, priceCents: 1_898, storeId: 'SIM-0000', observedAt: NOW - 2 * HOUR, ...observation })],
  ...overrides,
})

const theirs = (overrides: Partial<AcceptedMatch> = {}, observation: Partial<ObservationView> = {}): AcceptedMatch => ({
  matchId: 50,
  targetProductId: 200,
  matchType: 'exact',
  status: 'auto_accepted',
  confidence: 0.97,
  targetPackCount: 8,
  isTargetActive: true,
  isTargetThirdParty: false,
  observations: [seen(observation)],
  ...overrides,
})

const NO_DETAILS = { flags: [], competitorAvailability: 'in_stock', competitorRegularPriceCents: null, outlier: null, acceptedMatches: 1 }

describe('compareProduct: the row', () => {
  it('compares our price with the same item at the competitor', () => {
    expect(compareProduct(ours(), [theirs()], SETTINGS)).toEqual({
      sourceProductId: 1,
      matchId: 50,
      matchType: 'exact',
      matchConfidence: 0.97,
      matchStatus: 'auto_accepted',
      packRatioBps: 10_000,
      selfObservationId: 10,
      competitorObservationId: 100,
      selfPriceCents: 1_898,
      competitorPriceCents: 1_797,
      competitorEquivPriceCents: 1_797,
      gapCents: 101,
      gapBps: 562,
      position: 'pricier',
      exclusionReason: null,
      details: NO_DETAILS,
    })
  })

  it('converts another pack size to ours before comparing', () => {
    const row = compareProduct(ours(), [theirs({ matchType: 'equivalent', targetPackCount: 16 }, { priceCents: 2_997 })], SETTINGS)
    expect(row).toMatchObject({ packRatioBps: 20_000, competitorPriceCents: 2_997, competitorEquivPriceCents: 1_499, gapCents: 399, gapBps: 2_662, position: 'pricier', exclusionReason: null })
  })

  it('reports cheaper and parity', () => {
    expect(compareProduct(ours({}, { priceCents: 1_500 }), [theirs()], SETTINGS)).toMatchObject({ gapCents: -297, gapBps: -1_653, position: 'cheaper' })
    expect(compareProduct(ours({}, { priceCents: 1_800 }), [theirs()], SETTINGS)).toMatchObject({ gapCents: 3, position: 'parity' })
  })

  it('writes a row for a product with no accepted match, with our price on it', () => {
    expect(compareProduct(ours(), [], SETTINGS)).toEqual({
      sourceProductId: 1,
      matchId: null,
      matchType: null,
      matchConfidence: null,
      matchStatus: null,
      packRatioBps: null,
      selfObservationId: 10,
      competitorObservationId: null,
      selfPriceCents: 1_898,
      competitorPriceCents: null,
      competitorEquivPriceCents: null,
      gapCents: null,
      gapBps: null,
      position: 'not_comparable',
      exclusionReason: 'no_match',
      details: { flags: [], competitorAvailability: null, competitorRegularPriceCents: null, outlier: null, acceptedMatches: 0 },
    })
  })
})

describe('compareProduct: prices that may not be used', () => {
  it.each([
    ['self_price_missing', ours({ observations: [] }), null],
    ['self_price_not_ok', ours({}, { priceStatus: 'unavailable', priceCents: null }), 10],
    ['self_price_stale', ours({}, { observedAt: NOW - 11 * DAY }), 10],
  ] as const)('excludes the row as %s and keeps the trace', (reason, self, observationId) => {
    const row = compareProduct(self, [theirs()], SETTINGS)
    expect(row).toMatchObject({ position: 'not_comparable', exclusionReason: reason, selfObservationId: observationId, selfPriceCents: null, gapCents: null, matchId: 50, competitorPriceCents: 1_797 })
  })

  it('excludes a price of ours from another store when our store is pinned', () => {
    const row = compareProduct(ours(), [theirs()], { ...SETTINGS, selfStoreId: '1234' })
    expect(row).toMatchObject({ exclusionReason: 'self_other_store', selfPriceCents: null })
  })

  it.each([
    ['competitor_price_missing', theirs({ observations: [] }), null],
    ['competitor_price_not_ok', theirs({}, { priceStatus: 'hidden', priceCents: null }), 100],
    ['competitor_other_store', theirs({}, { storeId: '0121' }), 100],
    ['competitor_price_stale', theirs({}, { observedAt: NOW - 11 * DAY }), 100],
  ] as const)('excludes the row as %s and keeps the trace', (reason, match, observationId) => {
    const row = compareProduct(ours(), [match], SETTINGS)
    expect(row).toMatchObject({ position: 'not_comparable', exclusionReason: reason, matchId: 50, competitorObservationId: observationId, competitorPriceCents: null, competitorEquivPriceCents: null, selfPriceCents: 1_898 })
  })

  it('does not fall back to an older ok price when the newest one is hidden', () => {
    const match = theirs({ observations: [seen({ id: 101, priceStatus: 'hidden', priceCents: null }), seen({ id: 100, observedAt: NOW - DAY, pipelineRunId: 4 })] })
    expect(compareProduct(ours(), [match], SETTINGS)).toMatchObject({ exclusionReason: 'competitor_price_not_ok', competitorObservationId: 101 })
  })

  it('excludes two fresh prices observed more than 72 hours apart', () => {
    const row = compareProduct(ours({}, { observedAt: NOW - 4 * DAY }), [theirs()], SETTINGS)
    expect(row).toMatchObject({ position: 'not_comparable', exclusionReason: 'prices_too_far_apart', selfPriceCents: 1_898, competitorPriceCents: 1_797, gapCents: null })
    expect(compareProduct(ours({}, { observedAt: NOW - HOUR - 72 * HOUR }), [theirs()], SETTINGS).exclusionReason).toBeNull()
  })

  it('excludes a delisted product and a third-party seller', () => {
    expect(compareProduct(ours(), [theirs({ isTargetActive: false })], SETTINGS)).toMatchObject({ exclusionReason: 'target_delisted', position: 'not_comparable' })
    expect(compareProduct(ours(), [theirs({ isTargetThirdParty: true })], SETTINGS)).toMatchObject({ exclusionReason: 'third_party_seller', position: 'not_comparable' })
  })

  it('cannot convert a pack size nobody could read', () => {
    expect(compareProduct(ours(), [theirs({ matchType: 'equivalent', targetPackCount: null })], SETTINGS)).toMatchObject({ exclusionReason: 'pack_count_unknown', packRatioBps: null, competitorPriceCents: 1_797, competitorEquivPriceCents: null })
    expect(compareProduct(ours({ packCount: null }), [theirs({ matchType: 'equivalent' })], SETTINGS)).toMatchObject({ exclusionReason: 'pack_count_unknown' })
  })

  it('takes a same-item match as the same pack when a pack size could not be read', () => {
    expect(compareProduct(ours({ packCount: null }), [theirs()], SETTINGS)).toMatchObject({ exclusionReason: null, packRatioBps: 10_000, competitorEquivPriceCents: 1_797 })
  })

  it('refuses a converted price that rounds to nothing', () => {
    const row = compareProduct(ours({ packCount: 1 }), [theirs({ matchType: 'equivalent', targetPackCount: 24 }, { priceCents: 1 })], SETTINGS)
    expect(row).toMatchObject({ exclusionReason: 'competitor_price_not_ok', position: 'not_comparable', gapBps: null })
  })

  it('names the missing match before anything else, and our own price before theirs', () => {
    expect(compareProduct(ours({ observations: [] }), [], SETTINGS).exclusionReason).toBe('no_match')
    expect(compareProduct(ours({ observations: [] }), [theirs({ observations: [] })], SETTINGS).exclusionReason).toBe('self_price_missing')
  })
})

describe('compareProduct: shown but not counted', () => {
  it('compares a similar product for display only', () => {
    const row = compareProduct(ours(), [theirs({ matchType: 'comparable' })], SETTINGS)
    expect(row).toMatchObject({ position: 'pricier', gapCents: 101, exclusionReason: 'comparable_only' })
  })

  it('compares packs too far apart in size for display only', () => {
    const row = compareProduct(ours(), [theirs({ matchType: 'equivalent', targetPackCount: 36 }, { priceCents: 2_196 })], SETTINGS)
    expect(row).toMatchObject({ packRatioBps: 45_000, competitorEquivPriceCents: 488, position: 'pricier', exclusionReason: 'pack_ratio_out_of_bounds' })
  })
})

describe('compareProduct: which match stands for the product', () => {
  const equivalent = (targetProductId: number, targetPackCount: number, overrides: Partial<AcceptedMatch> = {}, observation: Partial<ObservationView> = {}): AcceptedMatch =>
    theirs({ matchId: targetProductId, targetProductId, matchType: 'equivalent', targetPackCount, ...overrides }, { id: targetProductId, ...observation })

  it('prefers the same item to another pack size, and that to a similar product', () => {
    const matches = [theirs({ matchId: 1, targetProductId: 201, matchType: 'comparable' }), equivalent(202, 16), theirs({ matchId: 3, targetProductId: 203 })]
    expect(compareProduct(ours(), matches, SETTINGS)).toMatchObject({ matchId: 3, details: { acceptedMatches: 3 } })
    expect(compareProduct(ours(), matches.slice(0, 2), SETTINGS)).toMatchObject({ matchId: 202 })
  })

  it('prefers a fresh match of a lower kind to a stale one of a higher kind', () => {
    const matches = [theirs({ matchId: 1, targetProductId: 201 }, { observedAt: NOW - 30 * DAY }), equivalent(202, 16)]
    expect(compareProduct(ours(), matches, SETTINGS)).toMatchObject({ matchId: 202, exclusionReason: null })
  })

  it('keeps the best match on the row when none can be compared, with its reason', () => {
    const matches = [equivalent(202, 16, {}, { observedAt: NOW - 30 * DAY }), theirs({ matchId: 1, targetProductId: 201 }, { priceStatus: 'hidden', priceCents: null })]
    expect(compareProduct(ours(), matches, SETTINGS)).toMatchObject({ matchId: 1, exclusionReason: 'competitor_price_not_ok' })
  })

  it('prefers the listing stocked at the store, then the one with unknown stock, then the one out of stock', () => {
    // Coppertop C 8-pack: two listings of one product, $18.31 in stock and $18.79 with stock unknown.
    const stocked = theirs({ matchId: 1, targetProductId: 301, status: 'approved', confidence: 0 }, { priceCents: 1_831 })
    const unknown = theirs({ matchId: 2, targetProductId: 300, status: 'approved', confidence: 0 }, { priceCents: 1_779, availability: 'unknown' })
    const gone = theirs({ matchId: 3, targetProductId: 299 }, { priceCents: 1_700, availability: 'out_of_stock' })
    expect(compareProduct(ours(), [gone, unknown, stocked], SETTINGS)).toMatchObject({ matchId: 1, competitorPriceCents: 1_831 })
    expect(compareProduct(ours(), [gone, unknown], SETTINGS)).toMatchObject({ matchId: 2, details: { flags: ['competitor_stock_unknown'], competitorAvailability: 'unknown' } })
    expect(compareProduct(ours(), [gone], SETTINGS)).toMatchObject({ matchId: 3, details: { flags: ['competitor_out_of_stock'] }, exclusionReason: null })
  })

  it('counts limited stock as stocked', () => {
    const limited = theirs({ matchId: 1, targetProductId: 301 }, { availability: 'limited' })
    const unknown = theirs({ matchId: 2, targetProductId: 300 }, { availability: 'unknown' })
    expect(compareProduct(ours(), [unknown, limited], SETTINGS)).toMatchObject({ matchId: 1, details: { flags: [] } })
  })

  it('prefers the pack size closest to ours, whichever side it is on', () => {
    expect(compareProduct(ours(), [equivalent(202, 16), equivalent(203, 12), equivalent(204, 4)], SETTINGS)).toMatchObject({ matchId: 203 })
    // A pack half the size and one twice the size are equally close: the next rule decides.
    expect(compareProduct(ours(), [equivalent(202, 16, {}, { priceCents: 3_000 }), equivalent(204, 4, {}, { priceCents: 700 })], SETTINGS)).toMatchObject({ matchId: 204 })
  })

  it("counts a person's approval as full confidence, whatever is stored", () => {
    const byRule = theirs({ matchId: 1, targetProductId: 201, confidence: 0.97 })
    const byPerson = theirs({ matchId: 2, targetProductId: 202, status: 'approved', confidence: 0 })
    expect(compareProduct(ours(), [byRule, byPerson], SETTINGS)).toMatchObject({ matchId: 2, matchConfidence: 0, matchStatus: 'approved' })
  })

  it('prefers the lower price, then the lower product id', () => {
    const dear = theirs({ matchId: 1, targetProductId: 201 }, { priceCents: 1_900 })
    const cheap = theirs({ matchId: 2, targetProductId: 202 }, { priceCents: 1_700 })
    expect(compareProduct(ours(), [dear, cheap], SETTINGS)).toMatchObject({ matchId: 2 })
    const twin = theirs({ matchId: 3, targetProductId: 150 }, { priceCents: 1_700 })
    expect(compareProduct(ours(), [cheap, twin], SETTINGS)).toMatchObject({ matchId: 3 })
  })
})

describe('compareProduct: what the reader is told', () => {
  it('compares with a promotion price, says so, and keeps the regular price', () => {
    const row = compareProduct(ours(), [theirs({}, { priceCents: 1_587, isPromo: true, regularPriceCents: 2_497 })], SETTINGS)
    expect(row).toMatchObject({ competitorPriceCents: 1_587, gapCents: 311, details: { flags: ['competitor_promo'], competitorRegularPriceCents: 2_497 } })
  })

  it('says when our own price is a promotion', () => {
    expect(compareProduct(ours({}, { isPromo: true, regularPriceCents: 2_198 }), [theirs()], SETTINGS).details.flags).toEqual(['self_promo'])
    expect(compareProduct(ours({}, { isPromo: true }), [], SETTINGS).details.flags).toEqual(['self_promo'])
  })

  it('marks a price far out of line with the one nearby pack of the same product, without stopping it', () => {
    // Ultimate Lithium AAA: the 4-pack at $3.72 a cell, the 8-pack at $2.00.
    const fourPack = theirs({ matchId: 1, targetProductId: 201, targetPackCount: 4 }, { priceCents: 1_488 })
    const eightPack = theirs({ matchId: 2, targetProductId: 202, matchType: 'equivalent', targetPackCount: 8 }, { id: 101, priceCents: 1_599 })
    const row = compareProduct(ours({ packCount: 4 }), [fourPack, eightPack], SETTINGS)
    expect(row.details).toMatchObject({ flags: ['price_outlier'], outlier: { direction: 'above', siblings: 1, holds: false, nearestPriceCents: 1_599, nearestPackCount: 8 } })
    expect(row.exclusionReason).toBeNull()
  })

  it('judges a promoted pack by its regular price, so a promotion is not taken for a mistake', () => {
    const fourPack = theirs({ matchId: 1, targetProductId: 201, targetPackCount: 4 }, { priceCents: 1_488 })
    const eightPack = theirs({ matchId: 2, targetProductId: 202, matchType: 'equivalent', targetPackCount: 8 }, { id: 101, priceCents: 1_599, isPromo: true, regularPriceCents: 2_799 })
    expect(compareProduct(ours({ packCount: 4 }), [fourPack, eightPack], SETTINGS).details.outlier).toBeNull()
  })

  it('leaves similar products and unusable prices out of the outlier check', () => {
    const fourPack = theirs({ matchId: 1, targetProductId: 201, targetPackCount: 4 }, { priceCents: 1_488 })
    const similar = theirs({ matchId: 2, targetProductId: 202, matchType: 'comparable', targetPackCount: 4 }, { id: 101, priceCents: 500 })
    const stale = theirs({ matchId: 3, targetProductId: 203, matchType: 'equivalent', targetPackCount: 8 }, { id: 102, priceCents: 900, observedAt: NOW - 30 * DAY })
    expect(compareProduct(ours({ packCount: 4 }), [fourPack, similar, stale], SETTINGS).details.outlier).toBeNull()
  })
})
