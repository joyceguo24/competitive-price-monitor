import { describe, expect, it } from 'vitest'
import { currentObservation, priceProblem, referencePriceCents } from './observation'
import { equivalentPriceCents, isPackRatioWithin, packRatioBps, priceGap } from './price-math'
import type { ObservationView } from './types'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = Date.UTC(2026, 10, 27, 12)
const FRESH = { asOf: NOW, maxAgeMs: 10 * DAY }

const seen = (overrides: Partial<ObservationView> = {}): ObservationView => ({
  id: 1,
  pipelineRunId: 5,
  observedAt: NOW - HOUR,
  pageKind: 'listing',
  priceCents: 1_898,
  regularPriceCents: null,
  isPromo: false,
  priceStatus: 'ok',
  availability: 'in_stock',
  storeId: '6891',
  ...overrides,
})

describe('currentObservation', () => {
  it('is null for a product never observed', () => {
    expect(currentObservation([])).toBeNull()
  })

  it('is the newest observation', () => {
    const older = seen({ id: 1, pipelineRunId: 4, observedAt: NOW - 7 * DAY })
    const newer = seen({ id: 2, pipelineRunId: 5, observedAt: NOW - HOUR })
    expect(currentObservation([older, newer])).toBe(newer)
  })

  it('prefers the product page to the results list within one run, even when the list was read later', () => {
    const detail = seen({ id: 1, pageKind: 'detail', observedAt: NOW - 2 * HOUR })
    const listing = seen({ id: 2, pageKind: 'listing', observedAt: NOW - HOUR })
    expect(currentObservation([listing, detail])).toBe(detail)
  })

  it('does not reach back to the product page of an earlier run', () => {
    const oldDetail = seen({ id: 1, pipelineRunId: 4, pageKind: 'detail', observedAt: NOW - 7 * DAY })
    const listing = seen({ id: 2, pipelineRunId: 5, observedAt: NOW - HOUR })
    expect(currentObservation([oldDetail, listing])).toBe(listing)
  })

  it('takes the later row of two written at the same moment', () => {
    expect(currentObservation([seen({ id: 1 }), seen({ id: 2 })])?.id).toBe(2)
  })
})

describe('priceProblem', () => {
  it('accepts an ok price from the pinned store that is fresh', () => {
    expect(priceProblem(seen(), '6891', FRESH)).toBeNull()
  })

  it('names what is wrong, the first thing first', () => {
    expect(priceProblem(null, '6891', FRESH)).toBe('missing')
    expect(priceProblem(seen({ priceStatus: 'hidden', priceCents: null }), '6891', FRESH)).toBe('not_ok')
    expect(priceProblem(seen({ priceCents: 0 }), '6891', FRESH)).toBe('not_ok')
    expect(priceProblem(seen({ storeId: '1234' }), '6891', FRESH)).toBe('other_store')
    expect(priceProblem(seen({ observedAt: NOW - 10 * DAY - 1 }), '6891', FRESH)).toBe('stale')
  })

  it('counts ten days exactly as fresh', () => {
    expect(priceProblem(seen({ observedAt: NOW - 10 * DAY }), '6891', FRESH)).toBeNull()
  })

  it('treats a price with no store on it as another store when a store is pinned', () => {
    expect(priceProblem(seen({ storeId: null }), '6891', FRESH)).toBe('other_store')
  })

  it('accepts whatever store a price carries when none is pinned', () => {
    expect(priceProblem(seen({ storeId: 'SIM-0000' }), null, FRESH)).toBeNull()
    expect(priceProblem(seen({ storeId: null }), null, FRESH)).toBeNull()
  })

  it('accepts a price typed for later today', () => {
    expect(priceProblem(seen({ observedAt: NOW + 3 * HOUR }), null, FRESH)).toBeNull()
  })
})

describe('referencePriceCents', () => {
  it('is the regular price during a promotion, and the price otherwise', () => {
    expect(referencePriceCents(seen({ priceCents: 1_587, isPromo: true, regularPriceCents: 2_497 }))).toBe(2_497)
    expect(referencePriceCents(seen({ priceCents: 1_587, isPromo: true, regularPriceCents: null }))).toBe(1_587)
    expect(referencePriceCents(seen({ priceCents: 1_587, regularPriceCents: 2_497 }))).toBe(1_587)
  })
})

describe('price arithmetic', () => {
  it('converts the competitor price to our pack size, rounding half up', () => {
    // A 16-pack at $29.97 against our 8-pack: $14.985, so $14.99.
    expect(equivalentPriceCents(2_997, 8, 16)).toBe(1_499)
    expect(equivalentPriceCents(1_797, 8, 8)).toBe(1_797)
    expect(equivalentPriceCents(548, 8, 4)).toBe(1_096)
  })

  it('gives their pack size over ours in basis points', () => {
    expect(packRatioBps(8, 16)).toBe(20_000)
    expect(packRatioBps(8, 4)).toBe(5_000)
    expect(packRatioBps(4, 18)).toBe(45_000)
  })

  it('checks the pack ratio exactly at its bounds', () => {
    const bounds = { min: 5_000, max: 20_000 }
    expect(isPackRatioWithin(8, 4, bounds)).toBe(true)
    expect(isPackRatioWithin(8, 16, bounds)).toBe(true)
    expect(isPackRatioWithin(8, 17, bounds)).toBe(false)
    expect(isPackRatioWithin(9, 4, bounds)).toBe(false)
  })

  it('reports the gap as ours minus theirs, in cents and in basis points of theirs', () => {
    expect(priceGap(1_898, 1_797, 100)).toEqual({ gapCents: 101, gapBps: 562, position: 'pricier' })
    expect(priceGap(1_500, 1_797, 100)).toEqual({ gapCents: -297, gapBps: -1_653, position: 'cheaper' })
  })

  it('calls a gap under one percent parity, and exactly one percent not', () => {
    expect(priceGap(1_800, 1_797, 100)).toEqual({ gapCents: 3, gapBps: 17, position: 'parity' })
    expect(priceGap(1_797, 1_797, 100).position).toBe('parity')
    expect(priceGap(1_010, 1_000, 100).position).toBe('pricier')
    expect(priceGap(990, 1_000, 100).position).toBe('cheaper')
    expect(priceGap(1_000, 1_000, 0).position).toBe('parity')
  })
})
