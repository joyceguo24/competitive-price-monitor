import { describe, expect, it } from 'vitest'
import type { NormalizeInput } from '@/core/normalize/types'
import { MAX_TITLE_LENGTH, normalizeLightBulb } from './normalize'

const input = (overrides: Partial<NormalizeInput>): NormalizeInput => ({
  title: 'GE 65W Equivalent BR30 Relax LED HD Soft White Dimmable Indoor Bulb 2 Pk',
  brandRaw: 'GE',
  modelRaw: '93129046',
  specifications: null,
  packQuantity: null,
  ...overrides,
})

/** Home Depot's title and table for one BR30 bulb, in Home Depot's words. */
const HD_TITLE = '65-Watt Equivalent BR30 Dimmable LED Light Bulb Daylight 5000K (6-Pack)'
const SPEC = {
  'Bulb Shape Code': 'BR30',
  'Bulb Base Code': 'E26',
  'Color Temperature (K)': '5000',
  'Brightness (lumens)': '650',
  'Incandescent Equivalent Wattage (W)': '65',
  'Bulb Wattage (watts)': '7.2',
  Dimmable: 'Dimmable',
  'Package Quantity': '6',
  'Average Life (hours)': '15000',
  'Bulb Type': 'LED',
}

describe('normalizeLightBulb', () => {
  it("reads a complete record from a Fleet Farm name alone, and marks the base it took as the shape's usual one", () => {
    const result = normalizeLightBulb(input({}))
    expect(result).toMatchObject({ brandNorm: 'ge', modelNorm: '93129046', packCount: 2, inScope: true, scopeReason: null, attributesComplete: true })
    expect(result.attributes).toEqual({
      schema_version: 2,
      profile: 'light_bulbs',
      size: { value: 'br30_e26', source: 'size_code', conflict: null },
      chemistry: { value: '65w', source: 'title', conflict: null },
      rechargeable: { value: '2700k', source: 'title', conflict: null },
      pack_count: { value: 2, source: 'title', conflict: null },
      brand: { value: 'ge', source: 'structured_data', is_known: true },
      product_line: { value: 'relax-hd', source: 'title' },
      performance_tier: 'premium',
      capacity_mah: { value: null, source: 'none' },
      is_multi_size: false,
      attribute_conflict: false,
      details: { dimmable: 'Yes', technology: 'LED', shape: 'BR30' },
    })
  })

  it('reads a complete record from a Home Depot title that leaves the brand to the brand field', () => {
    const result = normalizeLightBulb(input({ title: '60-Watt Equivalent A19 Non-Dimmable LED Light Bulb Soft White (4-Pack)', brandRaw: 'EcoSmart', modelRaw: 'A7A19A60WUL01' }))
    expect(result.attributesComplete).toBe(true)
    expect(result.attributes).toMatchObject({
      size: { value: 'a19_e26', source: 'size_code', conflict: null },
      chemistry: { value: '60w', source: 'title', conflict: null },
      rechargeable: { value: '2700k', source: 'title', conflict: null },
      pack_count: { value: 4, source: 'title', conflict: null },
      brand: { value: 'ecosmart', source: 'structured_data', is_known: true },
      product_line: { value: null, source: 'none' },
      performance_tier: 'unknown',
      details: { dimmable: 'No', technology: 'LED', shape: 'A19' },
    })
  })

  it('prefers the specification table, then structured data, then the title', () => {
    const result = normalizeLightBulb(input({ title: HD_TITLE, brandRaw: 'EcoSmart', specifications: SPEC, packQuantity: 6 }))
    expect(result.attributes).toMatchObject({
      size: { value: 'br30_e26', source: 'spec_table', conflict: null },
      chemistry: { value: '65w', source: 'spec_table', conflict: null },
      rechargeable: { value: '5000k', source: 'spec_table', conflict: null },
      pack_count: { value: 6, source: 'spec_table', conflict: null },
      attribute_conflict: false,
      details: { lumens: '650', watts: '7.2', dimmable: 'Yes', technology: 'LED', life_hours: '15000', colour_temperature: '5000 K', shape: 'BR30' },
    })
    expect(normalizeLightBulb(input({ title: HD_TITLE, packQuantity: 6 })).attributes.pack_count).toEqual({ value: 6, source: 'structured_data', conflict: null })
  })

  it('keeps the higher-precedence value on a conflict and flags the product', () => {
    const spec = { ...SPEC, 'Bulb Shape Code': 'BR40', 'Incandescent Equivalent Wattage (W)': '85', 'Color Temperature (K)': '2700', 'Package Quantity': '2' }
    const { attributes } = normalizeLightBulb(input({ title: HD_TITLE, brandRaw: 'EcoSmart', specifications: spec }))
    expect(attributes.size).toEqual({ value: 'br40_e26', source: 'spec_table', conflict: { value: 'br30_e26', source: 'size_code' } })
    expect(attributes.chemistry).toEqual({ value: '85w', source: 'spec_table', conflict: { value: '65w', source: 'title' } })
    expect(attributes.rechargeable).toEqual({ value: '2700k', source: 'spec_table', conflict: { value: '5000k', source: 'title' } })
    expect(attributes.pack_count).toEqual({ value: 2, source: 'spec_table', conflict: { value: 6, source: 'title' } })
    expect(attributes.attribute_conflict).toBe(true)
  })

  it("takes the colour a GE line fixes when nothing else states it, and flags a title that contradicts it", () => {
    const fromLine = normalizeLightBulb(input({ title: 'GE 6W A19 Relax LED Light Bulbs 4 Pk' })).attributes
    expect(fromLine.rechargeable).toEqual({ value: '2700k', source: 'product_line', conflict: null })
    const contradicted = normalizeLightBulb(input({ title: 'GE 6W A19 Relax LED 5000K Light Bulbs 4 Pk' })).attributes
    expect(contradicted.rechargeable).toEqual({ value: '5000k', source: 'title', conflict: { value: '2700k', source: 'product_line' } })
    expect(contradicted.attribute_conflict).toBe(true)
  })

  it("keeps a PAR30's neck from the title when the table names only the shape, without a conflict", () => {
    const spec = { 'Bulb Shape Code': 'PAR30', 'Bulb Base Code': 'E26' }
    const { attributes } = normalizeLightBulb(input({ title: 'GE 75W Equivalent PAR30 Long Neck LED Daylight Outdoor Floodlight', specifications: spec }))
    expect(attributes.size).toEqual({ value: 'par30l_e26', source: 'size_code', conflict: null })
    expect(attributes.attribute_conflict).toBe(false)
  })

  it('assumes one bulb only when the title names one bulb and gives no count', () => {
    const single = normalizeLightBulb(input({ title: 'GE 150W A21 Crystal Clear Standard Light Bulb' }))
    expect(single.attributes.pack_count).toEqual({ value: 1, source: 'assumed_single', conflict: null })
    const plural = normalizeLightBulb(input({ title: 'GE 43W A19 Halogen Crystal Clear Light Bulbs' }))
    expect(plural.attributes.pack_count).toEqual({ value: null, source: 'none', conflict: null })
    expect(plural.attributesComplete).toBe(false)
    expect(normalizeLightBulb(input({ title: 'GE 43W A19 Halogen Crystal Clear Light Bulbs', packQuantity: 2 })).packCount).toBe(2)
    expect(normalizeLightBulb(input({ title: 'GE 150W A21 Crystal Clear Standard Light Bulb', packQuantity: 0 })).attributes.pack_count.source).toBe('assumed_single')
  })

  it('records a title whose several counts all differ from the stated one', () => {
    const title = 'A19 LED Light Bulb Soft White (4-Pack) 2 Pk'
    const disagreeing = normalizeLightBulb(input({ title, packQuantity: 8 })).attributes
    expect(disagreeing.pack_count).toEqual({ value: 8, source: 'structured_data', conflict: { value: 4, source: 'title' } })
    expect(disagreeing.attribute_conflict).toBe(true)
    expect(normalizeLightBulb(input({ title, packQuantity: 4 })).attributes.pack_count).toEqual({ value: 4, source: 'structured_data', conflict: null })
    expect(normalizeLightBulb(input({ title })).attributes.pack_count).toEqual({ value: null, source: 'none', conflict: null })
  })

  it('takes the watt class of a lumen output only for a standard shape, and marks it as inferred', () => {
    const fromTitle = normalizeLightBulb(input({ title: 'A19 LED Light Bulb 800 Lumens Soft White', brandRaw: null })).attributes
    expect(fromTitle.chemistry).toEqual({ value: '60w', source: 'size_code', conflict: null })
    const fromSpec = normalizeLightBulb(input({ title: 'LED Light Bulb', specifications: { 'Bulb Shape Code': 'A21', 'Brightness (lumens)': '1600' } })).attributes
    expect(fromSpec.chemistry).toEqual({ value: '100w', source: 'size_code', conflict: null })
    const reflector = normalizeLightBulb(input({ title: 'GT-Lite Dimmable BR30 Light Bulb 650 Lumen 2700K 6 Pk', brandRaw: 'GT-Lite' })).attributes
    expect(reflector.chemistry).toEqual({ value: 'unknown', source: 'none', conflict: null })
  })

  it('reads an incandescent bulb by its own wattage and keeps its details', () => {
    const result = normalizeLightBulb(input({ title: 'GE 100W A19 Incandescent Saf-T-Gard Rough Service Light Bulb 1 Pk', modelRaw: ' ' }))
    expect(result.attributes.chemistry).toEqual({ value: '100w', source: 'title', conflict: null })
    expect(result.attributes.rechargeable.value).toBe('unknown')
    expect(result.attributes.details).toEqual({ watts: '100', technology: 'Incandescent', shape: 'A19', feature: 'Rough service' })
    expect(result).toMatchObject({ attributesComplete: false, inScope: true, modelNorm: null })
  })

  it('keeps the facts a title gives beside the three keys', () => {
    const { details } = normalizeLightBulb(input({ title: 'GE 60W A21 Smart Wi-Fi LED Dusk to Dawn Light Bulb 800 Lumens 15,000-Hour Tunable White 1 Pk' })).attributes
    expect(details).toEqual({ lumens: '800', smart: 'Yes', life_hours: '15000', technology: 'LED', shape: 'A21', feature: 'Dusk to dawn' })
  })

  it('sets aside a product of another kind', () => {
    const result = normalizeLightBulb(input({ title: 'Sylvania SilverStar Halogen Headlight Bulb 9006STBP', brandRaw: 'Sylvania' }))
    expect(result).toMatchObject({ inScope: false, scopeReason: 'vehicle_bulb', attributesComplete: false })
  })

  it('reads several shapes as an assortment only when the title says it is one', () => {
    const assortment = normalizeLightBulb(input({ title: 'LED Light Bulb Variety Pack A19 and BR30 Soft White (6-Pack)', brandRaw: null }))
    expect(assortment.attributes).toMatchObject({ size: { value: 'multiple', source: 'title' }, is_multi_size: true })
    expect(assortment).toMatchObject({ inScope: false, scopeReason: 'mixed_pack', attributesComplete: false })
    const unclear = normalizeLightBulb(input({ title: 'A19 LED Light Bulb Soft White Fits BR30 Cans (4-Pack)', brandRaw: null }))
    expect(unclear.attributes.size).toEqual({ value: 'unknown', source: 'none', conflict: null })
    expect(unclear.inScope).toBe(true)
  })

  it('sets aside a shape outside the vocabulary', () => {
    const result = normalizeLightBulb(input({ title: 'GE Edison 40W G9 Halogen Low Voltage Light Bulb' }))
    expect(result.attributes.size.value).toBe('other')
    expect(result).toMatchObject({ inScope: false, scopeReason: 'shape_outside_vocabulary', attributesComplete: false })
  })

  it('reads the brand from the title when the brand field is empty, and no brand when neither gives one', () => {
    expect(normalizeLightBulb(input({ brandRaw: null })).brandNorm).toBe('ge')
    const none = normalizeLightBulb(input({ title: '60-Watt Equivalent A19 LED Light Bulb Soft White', brandRaw: null, modelRaw: null }))
    expect(none).toMatchObject({ brandNorm: null, modelNorm: null })
    expect(none.attributes.product_line).toEqual({ value: null, source: 'none' })
  })

  it('reads only the first part of an overlong title', () => {
    const title = `GE 60W LED Soft White Light Bulb 4 Pk${' x'.repeat(MAX_TITLE_LENGTH)} BR30`
    expect(normalizeLightBulb(input({ title })).attributes.size.value).toBe('unknown')
  })
})
