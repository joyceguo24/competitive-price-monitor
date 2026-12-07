import { describe, expect, it } from 'vitest'
import { BAG_TYPES, CLOSURES, capacityKey, capacityLabel, gallonsOf, isCapacityKey, isSingleCapacity, rangeCovers, rangeKey } from './vocabulary'

describe('the vocabularies', () => {
  it('lists bag types and closures as snake_case words', () => {
    expect([...BAG_TYPES, ...CLOSURES].every((value) => /^[a-z]+(?:_[a-z]+)*$/.test(value))).toBe(true)
    expect(BAG_TYPES).toContain('kitchen')
    expect(CLOSURES).toContain('drawstring')
  })
})

describe('capacity keys', () => {
  it('writes a whole or decimal number of gallons with the point as an underscore', () => {
    expect(capacityKey(13)).toBe('13_gal')
    expect(capacityKey(13.0)).toBe('13_gal')
    expect(capacityKey(2.6)).toBe('2_6_gal')
    expect(capacityKey(2.65)).toBe('2_65_gal')
    expect(capacityKey(100)).toBe('100_gal')
  })

  it('gives no key for a capacity no trash bag has', () => {
    expect(capacityKey(0)).toBeNull()
    expect(capacityKey(-4)).toBeNull()
    expect(capacityKey(101)).toBeNull()
    expect(capacityKey(Number.NaN)).toBeNull()
  })

  it('writes a range low to high, and a range of one value as that value', () => {
    expect(rangeKey(30, 33)).toBe('30_to_33_gal')
    expect(rangeKey(33, 30)).toBe('30_to_33_gal')
    expect(rangeKey(2.5, 4)).toBe('2_5_to_4_gal')
    expect(rangeKey(13, 13)).toBe('13_gal')
    expect(rangeKey(30, 330)).toBeNull()
  })

  it('reads a key back as gallons, a range as its upper end', () => {
    expect(gallonsOf('13_gal')).toBe(13)
    expect(gallonsOf('2_6_gal')).toBe(2.6)
    expect(gallonsOf('30_to_33_gal')).toBe(33)
    expect(gallonsOf('multiple')).toBeNull()
    expect(gallonsOf('unknown')).toBeNull()
  })

  it('tells a capacity key and a single capacity from anything else', () => {
    expect(isCapacityKey('13_gal')).toBe(true)
    expect(isCapacityKey('30_to_33_gal')).toBe(true)
    expect(isCapacityKey('kitchen')).toBe(false)
    expect(isSingleCapacity('13_gal')).toBe(true)
    expect(isSingleCapacity('30_to_33_gal')).toBe(false)
    expect(isSingleCapacity('multiple')).toBe(false)
  })

  it('knows whether a range covers a capacity', () => {
    expect(rangeCovers('13_to_16_gal', '13_gal')).toBe(true)
    expect(rangeCovers('13_to_16_gal', '16_gal')).toBe(true)
    expect(rangeCovers('13_to_16_gal', '30_gal')).toBe(false)
    expect(rangeCovers('13_gal', '13_gal')).toBe(false)
    expect(rangeCovers('unknown', '13_gal')).toBe(false)
  })

  it('labels a key in words', () => {
    expect(capacityLabel('13_gal')).toBe('13 gal')
    expect(capacityLabel('2_6_gal')).toBe('2.6 gal')
    expect(capacityLabel('30_to_33_gal')).toBe('30–33 gal')
    expect(capacityLabel('kitchen')).toBeNull()
  })
})
