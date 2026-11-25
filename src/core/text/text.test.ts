import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { canonicalizeText, normalizeModelNumber, tokenize } from './text'

describe('canonicalizeText', () => {
  it.each([
    ['  Energizer   MAX\tAA  ', 'energizer max aa'],
    ['Lowe’s “Coppertop”', 'lowe\'s "coppertop"'],
    ['Duracell® Coppertop™ AA', 'duracell coppertop aa'],
    ['9‑Volt – Alkaline', '9-volt - alkaline'],
    ['Café Crème', 'cafe creme'],
    ['ＡＡ batteries', 'aa batteries'],
    ['AA\u00a0Batteries\u200b', 'aa batteries'],
    ['', ''],
  ])('%j -> %j', (input, expected) => {
    expect(canonicalizeText(input)).toBe(expected)
  })

  it('is idempotent', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme' }), (input) => {
        const once = canonicalizeText(input)
        expect(canonicalizeText(once)).toBe(once)
      }),
    )
  })
})

describe('normalizeModelNumber', () => {
  it.each([
    ['E91BP-24', 'E91BP24'],
    ['e91bp 24', 'E91BP24'],
    ['815-8TFUS', '8158TFUS'],
    ['  522BP ', '522BP'],
    ['A76BPZ‑2', 'A76BPZ2'],
    ['---', ''],
  ])('%j -> %j', (input, expected) => {
    expect(normalizeModelNumber(input)).toBe(expected)
  })
})

describe('tokenize', () => {
  it('splits a title into canonical tokens', () => {
    expect(tokenize('Energizer MAX AA Batteries (24-Pack), Double A')).toEqual([
      'energizer',
      'max',
      'aa',
      'batteries',
      '24',
      'pack',
      'double',
      'a',
    ])
  })

  it('keeps decimal numbers together', () => {
    expect(tokenize('1.5V Lithium')).toEqual(['1.5v', 'lithium'])
  })

  it('keeps a number with thousands separators together', () => {
    expect(tokenize('Rechargeable 3,000 mAh, 1,000,000 cycles')).toEqual(['rechargeable', '3000', 'mah', '1000000', 'cycles'])
    expect(tokenize('AA, 24 pack')).toEqual(['aa', '24', 'pack'])
  })

  it('returns nothing for blank input', () => {
    expect(tokenize('   ')).toEqual([])
  })
})
