import { describe, expect, it } from 'vitest'
import { positionOnScale, shareOf, splitShares } from './proportion'

describe('the share of a whole, as a percentage for a bar', () => {
  it('is the part over the whole', () => {
    expect(shareOf(1, 4)).toBe(25)
    expect(shareOf(6, 6)).toBe(100)
  })

  it('is nothing for an empty or unknown whole, never a division by zero', () => {
    expect(shareOf(0, 0)).toBe(0)
    expect(shareOf(3, null)).toBe(0)
    expect(shareOf(Number.NaN, 4)).toBe(0)
  })

  it('stays within the bar when the part runs over the whole or below nothing', () => {
    expect(shareOf(7, 5)).toBe(100)
    expect(shareOf(-2, 5)).toBe(0)
  })
})

describe('a value placed on a scale', () => {
  it('is its distance from the low end, as a percentage of the scale', () => {
    expect(positionOnScale(10_000, { min: 8_000, max: 12_000 })).toBe(50)
    expect(positionOnScale(9_920, { min: 8_000, max: 12_000 })).toBeCloseTo(48)
  })

  it('stops at either end for a value off the scale', () => {
    expect(positionOnScale(13_500, { min: 8_000, max: 12_000 })).toBe(100)
    expect(positionOnScale(1_000, { min: 8_000, max: 12_000 })).toBe(0)
  })

  it('is the middle of a scale that has no width', () => {
    expect(positionOnScale(5, { min: 5, max: 5 })).toBe(50)
  })
})

describe('counts split into the shares of a stacked bar', () => {
  it('gives each count its share of the total, in the order given', () => {
    expect(splitShares([24, 10, 31])).toEqual([24 / 65 * 100, 10 / 65 * 100, 31 / 65 * 100])
  })

  it('gives every count nothing when there is nothing to split', () => {
    expect(splitShares([0, 0, 0])).toEqual([0, 0, 0])
    expect(splitShares([])).toEqual([])
  })

  it('treats a count below nothing as nothing', () => {
    expect(splitShares([-1, 1])).toEqual([0, 100])
  })
})
