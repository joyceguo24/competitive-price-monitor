import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { integerBetween, randomFrom, seedFromText } from './prng'

describe('randomFrom', () => {
  it('gives the same sequence for the same seed, pinned so stored simulated costs never shift', () => {
    const random = randomFrom(20_261_124)
    expect([random(), random(), random()]).toEqual([0.18385627632960677, 0.9644887810572982, 0.6337561893742532])
  })

  it('stays from 0 up to, not including, 1', () => {
    fc.assert(
      fc.property(fc.integer(), (seed) => {
        const random = randomFrom(seed)
        for (const value of [random(), random(), random(), random()]) {
          expect(value).toBeGreaterThanOrEqual(0)
          expect(value).toBeLessThan(1)
        }
      }),
    )
  })
})

describe('seedFromText', () => {
  it('is FNV-1a: the published test values', () => {
    expect(seedFromText('')).toBe(0x811c9dc5)
    expect(seedFromText('a')).toBe(0xe40c292c)
    expect(seedFromText('20261124:SIM-0001')).toBe(334_770_626)
  })

  it('tells neighbouring keys apart', () => {
    const seeds = new Set(Array.from({ length: 500 }, (_, index) => seedFromText(`20261124:${index}`)))
    expect(seeds.size).toBe(500)
  })
})

describe('integerBetween', () => {
  it('includes both ends and nothing outside them', () => {
    const random = randomFrom(7)
    const drawn = new Set(Array.from({ length: 300 }, () => integerBetween(random, 1, 6)))
    expect([...drawn].sort()).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('returns the only value of a range of one', () => {
    expect(integerBetween(randomFrom(1), 42, 42)).toBe(42)
  })
})
