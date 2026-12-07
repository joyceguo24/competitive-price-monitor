import { describe, expect, it } from 'vitest'
import { capacityInTitle, capacityOfSpecValue, capacitySaid, findCapacities, namesAssortment } from './capacity'

describe('findCapacities', () => {
  it.each([
    ['13 Gal. Tall Kitchen Drawstring Trash Bags (110-Count)', ['13_gal']],
    ['Glad 13 Gal Tall Kitchen Drawstring Trash Bags - 120 Ct', ['13_gal']],
    ['Glad 100 Ct 13 Gallon Force Flex Fragrance Free Draw String', ['13_gal']],
    ['Hefty 14 Ct 42-Gallon Contractor Load & Carry Contractor Bags', ['42_gal']],
    ['2.6 Gal. Small Trash Bags (60-Count)', ['2_6_gal']],
    ['Kitchen Trash Bags, 13gal, 80 ct', ['13_gal']],
    ['Kitchen Bags 13 Gallons', ['13_gal']],
    ['Trash Bags-13 Gallon', ['13_gal']],
    ['55-60 Gal. Trash Bags (50-Count)', ['55_to_60_gal']],
    ['30 to 33 Gallon Trash Bags', ['30_to_33_gal']],
    ['30 Gal. - 33 Gal. Trash Bags', ['30_to_33_gal']],
    ['4 Gal. and 8 Gal. Trash Bags', ['4_gal', '8_gal']],
    ['4 & 8 Gal. Trash Bags', ['4_gal', '8_gal']],
    ['13 Gal. Kitchen and 30 Gal. Large Trash Bags', ['13_gal', '30_gal']],
    ['13 Gal. Kitchen Bags, Fits 13 Gallon Cans', ['13_gal']],
  ])('reads %s', (title, expected) => {
    expect(findCapacities(title)).toEqual(expected)
  })

  it.each([
    'Gallon Freezer Bags (14-Count)',
    'Contractor Bags 3 mil 24 in. x 33 in.',
    'Bags Model E13 Gal',
    '1000 Gal. Water Tank',
    'TerraKing 54 cu ft Standard Leaf Bag',
    'Bags 0 Gal.',
    '30-33 Trash Bags',
  ])('reads no capacity in %s', (title) => {
    expect(findCapacities(title)).toEqual([])
  })
})

describe('capacitySaid', () => {
  it('gives one capacity, an assortment, or nothing', () => {
    expect(capacitySaid([])).toBeNull()
    expect(capacitySaid(['13_gal'])).toBe('13_gal')
    expect(capacitySaid(['4_gal', '8_gal'])).toBe('multiple')
    expect(capacitySaid(['30_to_33_gal', '40_to_45_gal'])).toBe('multiple')
  })

  it('reads a range that covers the one capacity named as the cans it fits, not a second size', () => {
    expect(capacitySaid(['13_gal', '13_to_16_gal'])).toBe('13_gal')
    expect(capacitySaid(['13_gal', '30_to_33_gal'])).toBe('multiple')
  })
})

describe('namesAssortment', () => {
  it.each(['Trash Bags, Assorted Sizes (90-Count)', 'Multi-Size Kitchen Bags', 'Mixed Sizes Trash Bags'])('says %s is an assortment', (title) => {
    expect(namesAssortment(title)).toBe(true)
  })

  it.each(['Glad OdorShield Variety Pack 13 Gal.', 'Assorted Scents Kitchen Bags'])('says %s is not', (title) => {
    expect(namesAssortment(title)).toBe(false)
  })
})

describe('capacityInTitle', () => {
  it('reads the capacity a title states, or an assortment', () => {
    expect(capacityInTitle('Glad 13 Gal Tall Kitchen Drawstring Trash Bags - 120 Ct')).toBe('13_gal')
    expect(capacityInTitle('Kitchen Trash Bags, Assorted Sizes, 4 Gal. (90-Count)')).toBe('multiple')
    expect(capacityInTitle('4 Gal. and 8 Gal. Trash Bags')).toBe('multiple')
  })

  it('reads "Tall Kitchen", the trade name of a 13-gallon bag, when no capacity is stated', () => {
    expect(capacityInTitle('Glad ForceFlex Plus Tall Kitchen Garbage Bags - 40 Ct')).toBe('13_gal')
    expect(capacityInTitle('Iron Brigade Tall Kitchen Trash Bags Drawstring - 50 Ct')).toBe('13_gal')
    expect(capacityInTitle('Glad 30 Gal Tall Kitchen Mountain Air Drawstring Trash Bags - 25 Ct')).toBe('30_gal')
  })

  it('reads nothing from a title that names no capacity', () => {
    expect(capacityInTitle('Glad 13 Gal Kitchen Quick-Tie Bags')).toBe('13_gal')
    expect(capacityInTitle('Glad Kitchen Bags - 45 Ct')).toBeNull()
    expect(capacityInTitle('Iron Brigade Small Garbage Bags - 30 Ct')).toBeNull()
  })
})

describe('capacityOfSpecValue', () => {
  it.each([
    ['13', ['13_gal']],
    ['13.0', ['13_gal']],
    [' 2.6 ', ['2_6_gal']],
    ['13 gal', ['13_gal']],
    ['33 Gallon', ['33_gal']],
    ['30-33', ['30_to_33_gal']],
    ['30 to 33', ['30_to_33_gal']],
  ])('reads a table value %s', (value, expected) => {
    expect(capacityOfSpecValue(value)).toEqual(expected)
  })

  it.each(['Varies', '', '0', '250', 'Tall Kitchen'])('reads nothing from %s', (value) => {
    expect(capacityOfSpecValue(value)).toEqual([])
  })
})
