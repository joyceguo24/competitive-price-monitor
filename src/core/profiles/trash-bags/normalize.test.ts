import { describe, expect, it } from 'vitest'
import type { NormalizeInput } from '@/core/normalize/types'
import { MAX_TITLE_LENGTH, normalizeTrashBag } from './normalize'

const input = (overrides: Partial<NormalizeInput>): NormalizeInput => ({
  title: 'ForceFlexPlus 13 Gal. Tall Kitchen Drawstring Trash Bags, Unscented (80-Count)',
  brandRaw: 'Glad',
  modelRaw: '1258779',
  specifications: null,
  packQuantity: null,
  ...overrides,
})

const SPEC = { 'Bag Type': 'Tall Kitchen Bags', 'Capacity (gallons)': '13', 'Closure Type': 'Drawstring', 'Number of Pieces': '80', 'Color Family': 'White' }

describe('normalizeTrashBag', () => {
  it('reads a complete record from a Home Depot title alone', () => {
    expect(normalizeTrashBag(input({}))).toEqual({
      attributes: {
        schema_version: 2,
        profile: 'trash_bags',
        size: { value: '13_gal', source: 'title', conflict: null },
        chemistry: { value: 'kitchen', source: 'title', conflict: null },
        rechargeable: { value: 'drawstring', source: 'title', conflict: null },
        pack_count: { value: 80, source: 'title', conflict: null },
        brand: { value: 'glad', source: 'structured_data', is_known: true },
        product_line: { value: 'forceflex-plus', source: 'title' },
        performance_tier: 'premium',
        capacity_mah: { value: null, source: 'none' },
        is_multi_size: false,
        attribute_conflict: false,
        details: { scent: 'unscented' },
      },
      brandNorm: 'glad',
      modelNorm: '1258779',
      packCount: 80,
      inScope: true,
      scopeReason: null,
      attributesComplete: true,
    })
  })

  /** Fleet Farm names built from its sitemap of 4 December 2026, and Home Depot titles in its own style. */
  it.each([
    // title, brand field, capacity, type, its source, closure, its source, count, line, scope reason, complete
    ['Glad 13 Gal Tall Kitchen Drawstring Trash Bags - 120 Ct', 'Glad', '13_gal', 'kitchen', 'title', 'drawstring', 'title', 120, null, null, true],
    ['Hefty 13 Gal Ultra Strong Scented Trash Bags - 80 Ct', 'Hefty', '13_gal', 'kitchen', 'size_code', 'unknown', 'none', 80, 'ultra-strong', null, false],
    ['Hefty 13 Gal Strong Trash Can Liner - 120 Ct', 'Hefty', '13_gal', 'kitchen', 'size_code', 'unknown', 'none', 120, 'strong', null, false],
    ['Essential Everyday 30 Gal Heavy Duty Flap Top Trash Bags - 40 Ct', 'Essential Everyday', '30_gal', 'large', 'size_code', 'flap_tie', 'title', 40, null, null, true],
    ['Iron Hold 42 Gal Black Heavy Duty Contractor Wing Tie Trash Bags - 20 Ct', 'Iron Hold', '42_gal', 'contractor', 'title', 'flap_tie', 'title', 20, null, null, true],
    ['Fleet Farm 5 Pk Lawn & Leaf Bags', null, 'unknown', 'lawn_and_leaf', 'title', 'unknown', 'none', 5, null, null, false],
    ['Glad 100 Ct 13 Gallon Force Flex Fragrance Free Draw String', 'Glad', '13_gal', 'kitchen', 'size_code', 'drawstring', 'title', 100, 'forceflex', null, true],
    ['Color Scents 8 Gal Vanilla Flower Scent Medium Twist Tie Trash Bags, Yellow - 45 Ct', 'Color Scents', '8_gal', 'small', 'title', 'twist_tie', 'title', 45, null, null, true],
    ['Hefty 14 Ct 42 Gallon Contractor Load & Carry Contractor Bags', 'Hefty', '42_gal', 'contractor', 'title', 'unknown', 'none', 14, 'load-and-carry', null, false],
    ['Iron Brigade 55 Gal Clear Trash & Leaf Clean-Up Bags - 10 Ct', 'Iron Brigade', '55_gal', 'contractor', 'title', 'unknown', 'none', 10, null, null, false],
    ['Iron Brigade 33 Gal Recycling Bags - 30 Ct', 'Iron Brigade', '33_gal', 'recycling', 'title', 'unknown', 'none', 30, null, null, false],
    ['13 Gal Tall Kitchen Drawstring Trash Bags - 20 Ct', null, '13_gal', 'kitchen', 'title', 'drawstring', 'title', 20, null, null, true],
    ['Glad Scented Pet Waste Bags - 90 Ct', 'Glad', 'unknown', 'unknown', 'none', 'unknown', 'none', 90, null, 'pet_waste', false],
    ['42 Gal. Contractor Bags (32-Count)', 'HDX', '42_gal', 'contractor', 'title', 'unknown', 'none', 32, null, null, false],
    ['42 Gal. Heavy Duty Contractor Bags with Flap Ties (20-Count)', 'Husky', '42_gal', 'contractor', 'title', 'flap_tie', 'title', 20, null, null, true],
    ['33 Gal. Extra Large Drawstring Trash Bags (40-Count)', 'HDX', '33_gal', 'large', 'title', 'drawstring', 'title', 40, null, null, true],
    ['39 Gal. Lawn and Leaf Drawstring Trash Bags (38-Count)', 'Hefty', '39_gal', 'lawn_and_leaf', 'title', 'drawstring', 'title', 38, null, null, true],
    ['30 Gal. Paper Lawn and Leaf Bags (5-Count)', 'HDX', '30_gal', 'paper_lawn', 'title', 'none', 'chemistry', 5, null, null, true],
    ['18 Gal. Compactor Bags (15-Count)', 'Glad', '18_gal', 'compactor', 'title', 'unknown', 'none', 15, null, null, false],
    ['Trash Bags 20 Gal. (30-Count)', null, '20_gal', 'unknown', 'none', 'unknown', 'none', 30, null, null, false],
    ['Glad Citrus Zest Tall Kitchen Drawstring Bags - 40 Ct', 'Glad', '13_gal', 'kitchen', 'title', 'drawstring', 'title', 40, null, null, true],
    ['Glad ForceFlex Plus Tall Kitchen Garbage Bags - 80 Ct', 'Glad', '13_gal', 'kitchen', 'title', 'unknown', 'none', 80, 'forceflex-plus', null, false],
  ])('reads %s', (title, brandRaw, size, type, typeSource, closure, closureSource, count, line, scopeReason, complete) => {
    const result = normalizeTrashBag(input({ title, brandRaw, modelRaw: null }))
    expect(result.attributes).toMatchObject({
      size: { value: size },
      chemistry: { value: type, source: typeSource },
      rechargeable: { value: closure, source: closureSource },
      pack_count: { value: count },
      product_line: { value: line },
    })
    expect(result).toMatchObject({ packCount: count, scopeReason, inScope: scopeReason === null, attributesComplete: complete })
  })

  it('reads the brand from the title when the field names none, and keeps one the dictionary lacks', () => {
    expect(normalizeTrashBag(input({ title: 'Fleet Farm 5 Pk Lawn & Leaf Bags', brandRaw: null })).brandNorm).toBe('fleet-farm')
    const unknown = normalizeTrashBag(input({ brandRaw: 'Tough Guy' }))
    expect(unknown.attributes.brand).toEqual({ value: 'tough guy', source: 'structured_data', is_known: false })
    expect(unknown.attributes.product_line).toEqual({ value: null, source: 'none' })
    expect(unknown.attributes.performance_tier).toBe('unknown')
  })

  it('prefers the specification table, then the retailer field, then the title', () => {
    const fromSpec = normalizeTrashBag(input({ specifications: SPEC, packQuantity: 80 })).attributes
    expect(fromSpec.size).toEqual({ value: '13_gal', source: 'spec_table', conflict: null })
    expect(fromSpec.chemistry).toEqual({ value: 'kitchen', source: 'spec_table', conflict: null })
    expect(fromSpec.rechargeable).toEqual({ value: 'drawstring', source: 'spec_table', conflict: null })
    expect(fromSpec.pack_count).toEqual({ value: 80, source: 'spec_table', conflict: null })
    expect(fromSpec.details).toEqual({ scent: 'unscented', colour: 'white' })
    expect(fromSpec.attribute_conflict).toBe(false)

    const fromQuantity = normalizeTrashBag(input({ packQuantity: 80 })).attributes
    expect(fromQuantity.pack_count).toEqual({ value: 80, source: 'structured_data', conflict: null })
  })

  it('keeps the higher-precedence value on a conflict and flags the product', () => {
    const spec = { 'Capacity (gallons)': '30', 'Bag Type': 'Outdoor', 'Closure Type': 'Flap Tie', 'Number of Pieces': '40' }
    const result = normalizeTrashBag(input({ specifications: spec }))
    expect(result.attributes.size).toEqual({ value: '30_gal', source: 'spec_table', conflict: { value: '13_gal', source: 'title' } })
    expect(result.attributes.chemistry).toEqual({ value: 'large', source: 'spec_table', conflict: { value: 'kitchen', source: 'title' } })
    expect(result.attributes.rechargeable).toEqual({ value: 'flap_tie', source: 'spec_table', conflict: { value: 'drawstring', source: 'title' } })
    expect(result.attributes.pack_count).toEqual({ value: 40, source: 'spec_table', conflict: { value: 80, source: 'title' } })
    expect(result.attributes.attribute_conflict).toBe(true)
    expect(result.packCount).toBe(40)
  })

  it('flags a product whose only disagreement is its closure', () => {
    const result = normalizeTrashBag(input({ specifications: { 'Closure Type': 'Twist Tie' } }))
    expect(result.attributes.rechargeable.conflict).toEqual({ value: 'drawstring', source: 'title' })
    expect(result.attributes.attribute_conflict).toBe(true)
  })

  it('flags a general type the capacity contradicts, and leaves a special type alone', () => {
    const odd = normalizeTrashBag(input({ title: 'Glad 30 Gal Tall Kitchen Mountain Air Drawstring Odor Shield w/ Clorox Trash Bags - 25 Ct' }))
    expect(odd.attributes.chemistry).toEqual({ value: 'kitchen', source: 'title', conflict: { value: 'large', source: 'size_code' } })
    expect(odd.attributes.attribute_conflict).toBe(true)
    expect(odd.attributes.product_line.value).toBe('odorshield')
    expect(odd.attributes.details.scent).toBe('mountain air')

    const recycling = normalizeTrashBag(input({ title: '13 Gal. Recycling Tall Kitchen Drawstring Bags, Blue (45-Count)' }))
    expect(recycling.attributes.chemistry).toEqual({ value: 'recycling', source: 'title', conflict: null })
    expect(recycling.attributes.attribute_conflict).toBe(false)
  })

  it('gives a paper lawn bag no closure from its type, unless a source names one', () => {
    const paper = normalizeTrashBag(input({ title: '30 Gal. Paper Lawn and Leaf Bags (5-Count)', brandRaw: 'HDX' }))
    expect(paper.attributes.rechargeable).toEqual({ value: 'none', source: 'chemistry', conflict: null })
    expect(paper.attributes.details.material).toBe('paper')
    const stated = normalizeTrashBag(input({ title: '30 Gal. Paper Lawn and Leaf Bags (5-Count)', specifications: { 'Closure Type': 'Flap Tie' } }))
    expect(stated.attributes.rechargeable).toEqual({ value: 'flap_tie', source: 'spec_table', conflict: null })
  })

  it('reads a package quantity of one as the box, not the bags', () => {
    expect(normalizeTrashBag(input({ packQuantity: 1 })).attributes.pack_count).toEqual({ value: 80, source: 'title', conflict: null })
    expect(normalizeTrashBag(input({ packQuantity: 2.5 })).attributes.pack_count).toEqual({ value: 80, source: 'title', conflict: null })
  })

  it('records a title whose several counts all differ from the stated one', () => {
    const title = '13 Gal. Tall Kitchen Drawstring Trash Bags (40-Count, 3-Pack)'
    expect(normalizeTrashBag(input({ title, packQuantity: 120 })).attributes.pack_count).toEqual({ value: 120, source: 'structured_data', conflict: null })
    const disagreeing = normalizeTrashBag(input({ title, packQuantity: 60 })).attributes
    expect(disagreeing.pack_count).toEqual({ value: 60, source: 'structured_data', conflict: { value: 120, source: 'title' } })
    expect(disagreeing.attribute_conflict).toBe(true)
    expect(normalizeTrashBag(input({ title })).attributes.pack_count).toEqual({ value: null, source: 'none', conflict: null })
  })

  it('leaves the count unknown when no source gives one: a bag is not sold alone', () => {
    const result = normalizeTrashBag(input({ title: 'Glad Tall Kitchen Drawstring Bags Antimicrobial' }))
    expect(result.attributes.pack_count).toEqual({ value: null, source: 'none', conflict: null })
    expect(result.packCount).toBeNull()
    expect(result.attributes.size.value).toBe('13_gal')
    expect(result.attributesComplete).toBe(false)
  })

  it('marks a pack of several capacities and sets it aside', () => {
    const several = normalizeTrashBag(input({ title: '4 Gal. and 8 Gal. Trash Bags (60-Count)' }))
    expect(several.attributes.size).toEqual({ value: 'multiple', source: 'title', conflict: null })
    expect(several.attributes.is_multi_size).toBe(true)
    expect(several).toMatchObject({ inScope: false, scopeReason: 'multi_size', attributesComplete: false })
    const assorted = normalizeTrashBag(input({ title: 'Kitchen Trash Bags, Assorted Sizes, 4 Gal. (90-Count)' }))
    expect(assorted.attributes.size.value).toBe('multiple')
  })

  it('reads only the first part of a very long title', () => {
    const result = normalizeTrashBag(input({ title: `${'x'.repeat(MAX_TITLE_LENGTH)} 13 Gal. (80-Count)` }))
    expect(result.attributes.size.value).toBe('unknown')
    expect(result.packCount).toBeNull()
  })

  it('normalizes the model number, and gives none for a blank one', () => {
    expect(normalizeTrashBag(input({ modelRaw: 'e-13g 80' })).modelNorm).toBe('E13G80')
    expect(normalizeTrashBag(input({ modelRaw: ' - ' })).modelNorm).toBeNull()
    expect(normalizeTrashBag(input({ modelRaw: null })).modelNorm).toBeNull()
  })

  it('gives the same record for the same input and leaves the input as it was', () => {
    const given = Object.freeze(input({ specifications: Object.freeze({ ...SPEC }) }))
    expect(normalizeTrashBag(given)).toEqual(normalizeTrashBag(given))
    expect(given.title).toBe(input({}).title)
  })
})
