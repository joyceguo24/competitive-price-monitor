import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { floorPriceCents, marginBps, meetsFloor } from './margin'

describe('floorPriceCents', () => {
  it('is the lowest price whose margin on price reaches the floor, not a markup on cost', () => {
    // REQUIREMENTS 6.3: at a $10.00 cost and a 15% floor the lowest price is $11.77, not $11.50.
    expect(floorPriceCents(1_000, 1_500)).toBe(1_177)
    expect(meetsFloor(1_177, 1_000, 1_500)).toBe(true)
    expect(meetsFloor(1_176, 1_000, 1_500)).toBe(false)
  })

  it('takes a price that lands exactly on the floor', () => {
    // $8.50 cost: $10.00 gives exactly 15%.
    expect(floorPriceCents(850, 1_500)).toBe(1_000)
  })

  it('is the cost itself when no margin is asked for', () => {
    expect(floorPriceCents(733, 0)).toBe(733)
  })

  it('never lets a price one cent lower meet the floor', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 500_000 }), fc.integer({ min: 0, max: 9_999 }), (cost, floorBps) => {
        const price = floorPriceCents(cost, floorBps)
        expect(Number.isSafeInteger(price)).toBe(true)
        expect(meetsFloor(price, cost, floorBps)).toBe(true)
        expect(meetsFloor(price - 1, cost, floorBps)).toBe(false)
      }),
    )
  })
})

describe('marginBps', () => {
  it('is gross margin on price, in basis points', () => {
    expect(marginBps(1_177, 1_000)).toBe(1_504)
    expect(marginBps(1_000, 850)).toBe(1_500)
    expect(marginBps(2_000, 1_000)).toBe(5_000)
  })

  it('is negative for a price below cost', () => {
    expect(marginBps(800, 1_000)).toBe(-2_500)
  })
})
