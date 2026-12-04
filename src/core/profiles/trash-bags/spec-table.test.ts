import { describe, expect, it } from 'vitest'
import { readSpecTable } from './spec-table'

const NO_FACTS = { capacities: [], type: null, closure: null, count: null, details: {} }

const SPEC = {
  'Bag Type': 'Tall Kitchen Bags',
  'Capacity (gallons)': '13',
  'Closure Type': 'Drawstring',
  'Number of Pieces': '110',
  'Color Family': 'White',
  Scent: 'Fresh Clean',
  'Product Thickness (mil.)': '.9',
  Material: 'Plastic',
  Returnable: '90-Day',
}

describe('readSpecTable', () => {
  it('reads the trash bag rows of a Home Depot table', () => {
    expect(readSpecTable(SPEC)).toEqual({
      capacities: ['13_gal'],
      type: 'kitchen',
      closure: 'drawstring',
      count: 110,
      details: { scent: 'fresh clean', thickness_mil: '0.9', colour: 'white', material: 'plastic' },
    })
  })

  it('gives no facts for a missing table, missing rows or values that say nothing', () => {
    expect(readSpecTable(null)).toEqual(NO_FACTS)
    expect(readSpecTable({ Returnable: '90-Day' })).toEqual(NO_FACTS)
    expect(readSpecTable({ 'Bag Type': 'Trash Bags', 'Capacity (gallons)': 'Varies', 'Closure Type': 'N/A', 'Number of Pieces': '0', Scent: 'N/A', 'Color Family': ' ' })).toEqual(NO_FACTS)
    expect(readSpecTable({ 'Capacity (gallons)': 'Tall Kitchen', Capacity: '13' }).capacities).toEqual(['13_gal'])
  })

  it('reads row names whatever their case, and a range or a closure in other words', () => {
    expect(readSpecTable({ 'CAPACITY (GAL.)': '30-33', 'closure type': 'Flat', 'Trash Bag Type': 'Contractor Bags' })).toMatchObject({
      capacities: ['30_to_33_gal'],
      closure: 'none',
      type: 'contractor',
    })
  })

  it('takes a package quantity of one for the box, not the bags', () => {
    expect(readSpecTable({ 'Package Quantity': '1' }).count).toBeNull()
    expect(readSpecTable({ 'Package Quantity': '50' }).count).toBe(50)
    expect(readSpecTable({ 'Number of Pieces': '40', 'Package Quantity': '1' }).count).toBe(40)
  })

  it('keeps a detail it has no word for as the table gives it', () => {
    expect(readSpecTable({ Fragrance: 'Unscented', Color: 'Multi-Color', 'Bag Material': 'Polyethylene', 'Thickness (mil)': 'Varies' }).details).toEqual({
      scent: 'unscented',
      colour: 'multi-color',
      material: 'plastic',
    })
  })
})
