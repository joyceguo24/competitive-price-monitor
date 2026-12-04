import { describe, expect, it } from 'vitest'
import { packCountsFromWords } from './pack-count'
import { wordsOf } from './words'

const countsIn = (title: string, isBattery = true) => packCountsFromWords(wordsOf(title), isBattery)

describe('packCountsFromWords', () => {
  it.each([
    ['M18 18V Lithium-Ion XC Extended Capacity 5.0Ah Battery Pack (2-Pack)', [2]],
    ['Milwaukee M18 REDLITHIUM XC 5.0 Ah Extended Capacity Battery Pack - 2 Pk', [2]],
    ['DEWALT 2 Pk 20V MAX 2.0A H Li-Ion Battery', [2]],
    ['Milwaukee 2 Pack M12 REDLITHIUM CP2.0 Batteries', [2]],
    ['Milwaukee M12 REDLITHIUM 1.5Ah Compact Battery Pack - 2 Pc', [2]],
    ['DEWALT 20V Lithium Ion Battery Pack - 4 Pk', [4]],
    ['DEWALT 20V MAX XR 4Ah Dual Pack Battey', [2]],
    ['20V MAX 5.0Ah Battery, Pack of 3', [3]],
    ['M18 REDLITHIUM XC5.0 Battery Pack', []],
    ['M18 REDLITHIUM HIGH OUTPUT XC5 Pack', []],
    ['M18 REDLITHIUM HIGH OUTPUT XC8.0 Pack', []],
    ['M18 REDLITHIUM XC5.0 Battery (2-Pack), 3 Pk', [2, 3]],
  ] as const)('%j -> %j', (title, expected) => {
    expect(countsIn(title)).toEqual(expected)
  })

  it('does not count the pieces of a tool kit, only its packs', () => {
    expect(countsIn('Milwaukee M12 FUEL 2-Tool Combo Kit - 6 Pc', false)).toEqual([])
    expect(countsIn('M18 LED Work Light (2-Pack)', false)).toEqual([2])
  })
})
