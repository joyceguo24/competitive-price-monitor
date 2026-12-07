import { describe, expect, it } from 'vitest'
import { BRANDS, brandHasLines, resolveBrand, resolveLine } from './brands'

describe('the brand dictionary', () => {
  it('has unique brand keys, and line keys unique within a brand', () => {
    const keys = BRANDS.map((entry) => entry.key)
    expect(new Set(keys).size).toBe(keys.length)
    BRANDS.forEach((entry) => {
      const lineKeys = entry.lines.map((line) => line.key)
      expect(new Set(lineKeys).size).toBe(lineKeys.length)
    })
  })
})

describe('resolveBrand', () => {
  it('reads the brand field first, as the dictionary key of a known brand', () => {
    expect(resolveBrand('Glad', 'ForceFlexPlus 13 Gal. Tall Kitchen')).toEqual({ value: 'glad', source: 'structured_data', is_known: true })
    expect(resolveBrand('GLAD®', 'Hefty Strong')).toEqual({ value: 'glad', source: 'structured_data', is_known: true })
    expect(resolveBrand('Ironhold', '')).toEqual({ value: 'iron-hold', source: 'structured_data', is_known: true })
    expect(resolveBrand('Essential Everyday', '')).toEqual({ value: 'essential-everyday', source: 'structured_data', is_known: true })
  })

  it('keeps a brand the dictionary lacks as cleaned-up text', () => {
    expect(resolveBrand('  Tough  Guy ', '')).toEqual({ value: 'tough guy', source: 'structured_data', is_known: false })
  })

  it('reads a known brand that opens the title when the field names none', () => {
    expect(resolveBrand(null, 'Hefty 13 Gal Ultra Strong Scented Trash Bags - 80 Ct')).toEqual({ value: 'hefty', source: 'title', is_known: true })
    expect(resolveBrand('', 'Fleet Farm 5 Pk Lawn & Leaf Bags')).toEqual({ value: 'fleet-farm', source: 'title', is_known: true })
    expect(resolveBrand('Unbranded', 'Glad')).toEqual({ value: 'glad', source: 'title', is_known: true })
  })

  it('reads no brand from a title that does not open with one', () => {
    expect(resolveBrand(null, '13 Gal Tall Kitchen Drawstring Trash Bags - 20 Ct')).toEqual({ value: null, source: 'none', is_known: false })
    expect(resolveBrand('Generic', 'Trash Bags for Glad Holders')).toEqual({ value: null, source: 'none', is_known: false })
  })
})

describe('resolveLine', () => {
  it.each([
    ['glad', 'ForceFlexPlus 13 Gal. Tall Kitchen Drawstring Trash Bags (80-Count)', 'forceflex-plus', 'premium'],
    ['glad', 'Glad ForceFlex Plus Tall Kitchen Garbage Bags - 40 Ct', 'forceflex-plus', 'premium'],
    ['glad', 'Glad Force Flex Tall Kitchen Pine-Sol Scented Drawstring Trash Bags - 40 Ct', 'forceflex', 'standard'],
    ['glad', 'Glad ForceFlex OdorShield 13 Gal Kitchen Bags - 34 Ct', 'forceflex', 'standard'],
    ['glad', 'Glad 110 Ct 13 Gallon Force-Flex Pine Sol Odor Shield Draw String', 'forceflex', 'standard'],
    ['glad', 'Glad Fresh Clean OdorShield Tall Kitchen Bags - 40 Ct', 'odorshield', 'unknown'],
    ['glad', 'Glad 13 Gal Kitchen Quick-Tie Bags - 80 Ct', 'quick-tie', 'unknown'],
    ['hefty', 'Hefty 13 Gal Ultra Strong Fabuloso Trash Bags - 40 Ct', 'ultra-strong', 'premium'],
    ['hefty', 'Hefty 30 Gal Extra Strong Large Drawstring Trash Bags - 28 Ct', 'extra-strong', 'unknown'],
    ['hefty', 'Hefty 14 ct 42 Gallon Contractor Load & Carry Contractor Bags', 'load-and-carry', 'unknown'],
    ['hefty', 'Load and Carry 42 Gal. Contractor Bags (32-Count)', 'load-and-carry', 'unknown'],
    ['hefty', 'Hefty Cinch Sak 13 Gal. Kitchen Bags', 'cinch-sak', 'unknown'],
    ['hefty', 'Hefty 30 Gal Multi-Purpose Trash Bags - 56 Ct', 'multipurpose', 'unknown'],
    ['hefty', 'Hefty 13 Gal Strong Trash Can Liner - 120 Ct', 'strong', 'standard'],
    ['ruffies', 'Ruffies 30 Gal Large Drawstring Flexx Stretch Trash Bags, Black - 15 Ct', 'flexx', 'unknown'],
  ])('reads %s line in %s', (brandKey, title, key, tier) => {
    expect(resolveLine(brandKey, title)).toEqual({ key, tier })
  })

  it('reads no line for a title naming none, an unknown brand or no brand', () => {
    expect(resolveLine('glad', 'Glad 13 Gal Tall Kitchen Drawstring Trash Bags - 120 Ct')).toBeNull()
    expect(resolveLine('hefty', 'Hefty 13 Gal Tall Kitchen Trash Bags - 45 Ct')).toBeNull()
    expect(resolveLine('tough guy', 'ForceFlex')).toBeNull()
    expect(resolveLine(null, 'ForceFlex')).toBeNull()
  })
})

describe('brandHasLines', () => {
  it('is true only for a brand whose lines the dictionary lists', () => {
    expect(brandHasLines('glad')).toBe(true)
    expect(brandHasLines('hdx')).toBe(false)
    expect(brandHasLines('tough guy')).toBe(false)
    expect(brandHasLines(null)).toBe(false)
  })
})
