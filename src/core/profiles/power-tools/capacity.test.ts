import { describe, expect, it } from 'vitest'
import { ampHourClassOf, ampHoursFromSpecValue, findAmpHours, findPackRatings, formatAmpHours } from './capacity'
import { wordsOf } from './words'

const ampHoursIn = (title: string) => findAmpHours(wordsOf(title))

describe('findAmpHours', () => {
  it.each([
    ['20V MAX XR Premium Lithium-Ion 5.0Ah Battery Pack', [5]],
    ['M18 REDLITHIUM XC 5.0 Ah Extended Capacity Battery Pack', [5]],
    ['M18 REDLITHIUM XC5.0 Extended Capacity Battery Pack', [5]],
    ['M12 REDLITHIUM CP2.0 Compact Battery Pack', [2]],
    ['M18 REDLITHIUM HIGH OUTPUT HD12.0 Battery Pack', [12]],
    ['M18 REDLITHIUM HIGH OUTPUT XC5 Battery Pack', [5]],
    ['M12 REDLITHIUM HIGH OUTPUT CP2.5Ah Battery Pack', [2.5]],
    ['DEWALT 20V MAX XR 4Ah Dual Pack Battey', [4]],
    ['DEWALT 2 Pk 20V MAX 2.0A H Li-Ion Battery', [2]],
    ['20V MAX 5.0 Amp Hour Battery', [5]],
    ['FLEXVOLT 20V/60V MAX 9.0Ah/3.0Ah Battery', [9]],
    ['FLEXVOLT 20V/60V MAX 12.0Ah/4.0Ah Battery', [12]],
    ['DEWALT 20V MAX Starter Kit with 4.0 Ah and 5.0 Ah Batteries and Charger', [4, 5]],
    ['M18 XC 6.0 Ah Battery, XC6.0', [6]],
    ['DEWALT 12V MAX-20V MAX-FLEXVOLT 6 Amp Fast Charger', []],
    ['M18 FUEL 1/2 in. Hammer Drill/Driver', []],
  ] as const)('%j -> %j', (title, expected) => {
    expect(ampHoursIn(title)).toEqual(expected)
  })
})

describe('findPackRatings', () => {
  it('reads a pack\'s rating written without "Ah", and only on a pack', () => {
    expect(findPackRatings(wordsOf('Milwaukee M12 REDLITHIUM 3.0 Compact Battery Pack'))).toEqual([3])
    expect(findPackRatings(wordsOf('Milwaukee M18 REDLITHIUM 2.0 Compact Battery'))).toEqual([2])
    expect(findPackRatings(wordsOf('M18 REDLITHIUM XC5.0 Battery, 2.0 lbs'))).toEqual([5])
    expect(findPackRatings(wordsOf('10.8V 2.0 lbs Battery'))).toEqual([])
    expect(findPackRatings(wordsOf('M12 Battery 4.5 in. Long'))).toEqual([])
  })
})

describe('ampHourClassOf', () => {
  it('names one rating from the list, any other rating or several as other, and none as nothing', () => {
    expect(ampHourClassOf([5])).toBe('5_0ah')
    expect(ampHourClassOf([12])).toBe('12_0ah')
    expect(ampHourClassOf([1.5])).toBe('1_5ah')
    expect(ampHourClassOf([7.5])).toBe('other')
    expect(ampHourClassOf([4, 5])).toBe('other')
    expect(ampHourClassOf([])).toBeNull()
  })
})

describe('ampHoursFromSpecValue', () => {
  it.each([
    ['5', 5],
    ['5.0', 5],
    ['5.0 Ah', 5],
    ['12 ah', 12],
    ['0', null],
    ['Not Applicable', null],
  ] as const)('%j -> %s', (value, expected) => {
    expect(ampHoursFromSpecValue(value)).toBe(expected)
  })
})

describe('formatAmpHours', () => {
  it('writes a rating as the makers do', () => {
    expect(formatAmpHours(5)).toBe('5.0 Ah')
    expect(formatAmpHours(12)).toBe('12.0 Ah')
  })
})
