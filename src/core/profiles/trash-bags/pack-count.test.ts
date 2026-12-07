import { describe, expect, it } from 'vitest'
import { countOfSpecValue, findBagCount } from './pack-count'

describe('findBagCount', () => {
  it.each([
    ['13 Gal. Tall Kitchen Drawstring Trash Bags (110-Count)', 110],
    ['Glad 13 Gal Tall Kitchen Drawstring Trash Bags - 120 Ct', 120],
    ['Glad 100 Ct 13 Gallon Force Flex Fragrance Free Draw String', 100],
    ['Hefty 14 ct 42 Gallon Contractor Load & Carry Contractor Bags', 14],
    ['Iron Brigade 42 Gal Black Contractor Bags - 24 Pk', 24],
    ['Fleet Farm 5 Pk Lawn & Leaf Bags', 5],
    ['30 Gal. Paper Lawn and Leaf Bags (5-Pack)', 5],
    ['Compactor Bags, Box of 20', 20],
    ['Trash Bags 80-Ct', 80],
    ['Trash Bags 80 ct.', 80],
    ['Contractor Bags, 50 Bags', 50],
    ['Heavy Duty 40 Trash Bags', 40],
    ['Can Liners (1,000-Count)', 1000],
    ['Drum Liners, 25/Box', 25],
    ['Kitchen Bags 2 Packs of 45', 90],
    ['Kitchen Bags, 2 x 45 Count', 90],
    ['Kitchen Bags 45 Count Each, 2 Pack', 90],
    ['Kitchen Bags (80-Count) 80-Pack', 80],
    ['Bags (36-Pack) 2-Pack, 72-Count', 72],
  ])('reads %s', (title, expected) => {
    expect(findBagCount(title)).toEqual({ kind: 'count', value: expected })
  })

  it('reads no count from capacities, thicknesses, dimensions or model numbers', () => {
    expect(findBagCount('42 Gal. 3 mil Contractor Bags 33 in. x 48 in.')).toEqual({ kind: 'none' })
    expect(findBagCount('Glad Tall Kitchen Drawstring Bags Antimicrobial')).toEqual({ kind: 'none' })
    expect(findBagCount('Bags Model 7151-60PK')).toEqual({ kind: 'none' })
  })

  it('reports counts that do not fit together, with a count times a pack as one reading', () => {
    expect(findBagCount('Kitchen Bags (40-Count, 3-Pack)')).toEqual({ kind: 'ambiguous', values: [3, 40, 120] })
    expect(findBagCount('Bags 40 Count 80 Count')).toEqual({ kind: 'ambiguous', values: [40, 80] })
    expect(findBagCount('Bags 2 Pack 3 Pack')).toEqual({ kind: 'ambiguous', values: [2, 3] })
    expect(findBagCount('Bags 40 Count, 2 Pack, 3 Pack')).toEqual({ kind: 'ambiguous', values: [2, 3, 40] })
    expect(findBagCount('Bags 45 Count Each, 50 Count')).toEqual({ kind: 'ambiguous', values: [45, 50] })
  })
})

describe('countOfSpecValue', () => {
  it.each([
    ['110', 110],
    ['110.0', 110],
    ['1,000', 1000],
    [' 40 ', 40],
  ])('reads %s', (value, expected) => {
    expect(countOfSpecValue(value)).toBe(expected)
  })

  it.each(['0', 'Varies', '', '40 per box'])('reads no count from %s', (value) => {
    expect(countOfSpecValue(value)).toBeNull()
  })
})
