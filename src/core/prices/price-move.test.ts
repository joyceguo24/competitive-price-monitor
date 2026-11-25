import { describe, expect, it } from 'vitest'
import { isLargePriceMove } from './price-move'

const HALF = 5_000

describe('isLargePriceMove', () => {
  it('flags a move of more than the threshold, up or down', () => {
    expect(isLargePriceMove(1000, 1501, HALF)).toBe(true)
    expect(isLargePriceMove(1000, 499, HALF)).toBe(true)
    expect(isLargePriceMove(1698, 169, HALF)).toBe(true)
    expect(isLargePriceMove(1698, 16_980, HALF)).toBe(true)
  })

  it('does not flag a move of exactly the threshold or less', () => {
    expect(isLargePriceMove(1000, 1500, HALF)).toBe(false)
    expect(isLargePriceMove(1000, 500, HALF)).toBe(false)
    expect(isLargePriceMove(1698, 1698, HALF)).toBe(false)
    expect(isLargePriceMove(1698, 2198, HALF)).toBe(false)
  })

  it('refuses amounts that are not whole cents, or an earlier price of zero', () => {
    expect(() => isLargePriceMove(0, 100, HALF)).toThrow(RangeError)
    expect(() => isLargePriceMove(10.5, 100, HALF)).toThrow(RangeError)
    expect(() => isLargePriceMove(100, -1, HALF)).toThrow(RangeError)
  })
})
