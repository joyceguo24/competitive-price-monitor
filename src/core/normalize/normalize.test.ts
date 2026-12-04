import { describe, expect, it } from 'vitest'
import { MAX_TITLE_LENGTH, normalizeProduct } from './normalize'
import { readSpecTable } from './spec-table'
import type { NormalizeInput } from './types'

const input = (overrides: Partial<NormalizeInput>): NormalizeInput => ({
  title: 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries',
  brandRaw: 'Energizer',
  modelRaw: 'E91SBP36H',
  specifications: null,
  packQuantity: null,
  ...overrides,
})

const SPEC = { 'Battery Capacity (mAh)': '2779.0', 'Battery Power Type': 'Alkaline', 'Battery Size': 'AA', 'Cell Type': 'Alkaline', 'Number in Package': '36', Voltage: '1.5 volt' }

describe('readSpecTable', () => {
  it('reads the battery rows of a Home Depot table', () => {
    expect(readSpecTable(SPEC)).toEqual({ sizes: { sizes: ['AA'], hasOther: false }, packCount: 36, chemistry: 'alkaline', rechargeable: 'unknown', capacityMah: 2779 })
  })

  it('gives no facts for a missing table, missing rows or unreadable values', () => {
    const none = { sizes: null, packCount: null, chemistry: 'unknown', rechargeable: 'unknown', capacityMah: null }
    expect(readSpecTable(null)).toEqual(none)
    expect(readSpecTable({ Returnable: '90-Day' })).toEqual(none)
    expect(readSpecTable({ 'Number in Package': 'Varies', 'Battery Size': ' ', 'Battery Capacity (mAh)': '0.0' })).toEqual(none)
    expect(readSpecTable({ 'Number in Package': '0' }).packCount).toBeNull()
  })

  it('reads row names whatever their case, and a rechargeable row or chemistry row that says so', () => {
    expect(readSpecTable({ 'BATTERY SIZE': '9-volt', 'package quantity': '2.0' })).toMatchObject({ sizes: { sizes: ['9V'] }, packCount: 2 })
    expect(readSpecTable({ Rechargeable: 'Yes' }).rechargeable).toBe('yes')
    expect(readSpecTable({ Rechargeable: 'No' }).rechargeable).toBe('no')
    expect(readSpecTable({ 'Cell Type': 'Rechargeable NiMH' })).toMatchObject({ chemistry: 'nimh', rechargeable: 'yes' })
    expect(readSpecTable({ 'Cell Type': 'Other', 'Battery Power Type': 'Lithium' }).chemistry).toBe('lithium')
  })
})

describe('normalizeProduct', () => {
  it('reads a complete record from a title alone', () => {
    const result = normalizeProduct(input({}))
    expect(result).toMatchObject({ brandNorm: 'energizer', modelNorm: 'E91SBP36H', packCount: 36, inScope: true, scopeReason: null, attributesComplete: true })
    expect(result.attributes).toEqual({
      size: { value: 'AA', source: 'title', conflict: null },
      chemistry: { value: 'alkaline', source: 'title', conflict: null },
      rechargeable: { value: 'no', source: 'chemistry', conflict: null },
      pack_count: { value: 36, source: 'title', conflict: null },
      brand: { value: 'energizer', source: 'structured_data', is_known: true },
      product_line: { value: 'max', source: 'title' },
      performance_tier: 'standard',
      capacity_mah: { value: null, source: 'none' },
      is_multi_size: false,
      attribute_conflict: false,
    })
  })

  it('prefers the specification table, then structured data, then the title', () => {
    const fromSpec = normalizeProduct(input({ specifications: SPEC, packQuantity: 36 })).attributes
    expect(fromSpec.size.source).toBe('spec_table')
    expect(fromSpec.chemistry.source).toBe('spec_table')
    expect(fromSpec.pack_count).toEqual({ value: 36, source: 'spec_table', conflict: null })
    expect(fromSpec.attribute_conflict).toBe(false)

    const fromQuantity = normalizeProduct(input({ packQuantity: 36 })).attributes
    expect(fromQuantity.pack_count).toEqual({ value: 36, source: 'structured_data', conflict: null })
  })

  it('keeps the higher-precedence value on a conflict and flags the product', () => {
    const result = normalizeProduct(input({ specifications: { ...SPEC, 'Battery Size': 'AAA', 'Number in Package': '24', 'Cell Type': 'Lithium', 'Battery Power Type': 'Lithium' } }))
    expect(result.attributes.size).toEqual({ value: 'AAA', source: 'spec_table', conflict: { value: 'AA', source: 'title' } })
    expect(result.attributes.pack_count).toEqual({ value: 24, source: 'spec_table', conflict: { value: 36, source: 'title' } })
    // The table says "Lithium", the title "Alkaline": the table is kept, as the lithium cell that does not recharge.
    expect(result.attributes.chemistry).toEqual({ value: 'lithium_primary', source: 'spec_table', conflict: { value: 'alkaline', source: 'title' } })
    expect(result.attributes.attribute_conflict).toBe(true)
    expect(result.packCount).toBe(24)
  })

  it('records a plain "lithium" that another source contradicts, whichever of the two ranks higher', () => {
    const belowTable = normalizeProduct(input({ title: 'AA Lithium Batteries (4-Pack)', modelRaw: null, specifications: { 'Cell Type': 'Alkaline' } }))
    expect(belowTable.attributes.chemistry).toEqual({ value: 'alkaline', source: 'spec_table', conflict: { value: 'lithium_primary', source: 'title' } })

    const aboveLine = normalizeProduct(input({ title: 'Max AA Batteries 4 Pack', modelRaw: null, specifications: { 'Cell Type': 'Lithium' } }))
    expect(aboveLine.attributes.chemistry).toEqual({ value: 'lithium_primary', source: 'spec_table', conflict: { value: 'alkaline', source: 'product_line' } })
    expect(aboveLine.attributes.attribute_conflict).toBe(true)

    const againstNimh = normalizeProduct(input({ title: 'AA Lithium Batteries (4-Pack)', brandRaw: null, modelRaw: null, specifications: { 'Cell Type': 'NiMH' } }))
    expect(againstNimh.attributes.chemistry.conflict).toEqual({ value: 'li_ion', source: 'title' })

    // A lower source that names a kind of lithium agrees with the word and settles it.
    const settledByLine = normalizeProduct(input({ title: 'Ultimate Lithium AA Batteries (4-Pack)', modelRaw: null }))
    expect(settledByLine.attributes.chemistry).toEqual({ value: 'lithium_primary', source: 'product_line', conflict: null })
  })

  it('reads "Not Rechargeable" as not rechargeable', () => {
    const result = normalizeProduct(input({ title: 'AA Lithium Batteries, Not Rechargeable, 4 Pack', brandRaw: null, modelRaw: null }))
    expect(result.attributes.chemistry.value).toBe('lithium_primary')
    expect(result.attributes.rechargeable).toEqual({ value: 'no', source: 'title', conflict: null })
  })

  it('asks the title when the size row of the table cannot be read', () => {
    const result = normalizeProduct(input({ title: 'MAX D Batteries (4-Pack), D Cell Alkaline Batteries', modelRaw: null, specifications: { 'Battery Size': 'Specialty' } }))
    expect(result.attributes.size).toEqual({ value: 'D', source: 'title', conflict: null })
    expect(result.inScope).toBe(true)
    const worded = normalizeProduct(input({ title: 'MAX Batteries (4-Pack)', modelRaw: null, specifications: { 'Battery Size': 'Size D' } }))
    expect(worded.attributes.size).toEqual({ value: 'D', source: 'spec_table', conflict: null })
  })

  it('records a title whose several counts all differ from the stated one', () => {
    const title = 'AA Alkaline Batteries (36-Pack), 2-Pack'
    const disagreeing = normalizeProduct(input({ title, modelRaw: null, packQuantity: 8 }))
    expect(disagreeing.attributes.pack_count).toEqual({ value: 8, source: 'structured_data', conflict: { value: 36, source: 'title' } })
    expect(disagreeing.attributes.attribute_conflict).toBe(true)
    const agreeing = normalizeProduct(input({ title, modelRaw: null, packQuantity: 36 }))
    expect(agreeing.attributes.pack_count).toEqual({ value: 36, source: 'structured_data', conflict: null })
  })

  it('flags a model number that disagrees with the title, without using it', () => {
    const result = normalizeProduct(input({ modelRaw: 'E92BP-4' }))
    expect(result.attributes.size).toEqual({ value: 'AA', source: 'title', conflict: { value: 'AAA', source: 'model_decode' } })
    expect(result.attributes.attribute_conflict).toBe(true)
  })

  it('fills a size and chemistry the title leaves out from the model number', () => {
    const result = normalizeProduct(input({ title: 'HDX 12-Pack PDQ', brandRaw: 'HDX', modelRaw: '7181-12PDQ' }))
    expect(result.attributes.size).toEqual({ value: '9V', source: 'model_decode', conflict: null })
    expect(result.attributes.chemistry).toEqual({ value: 'alkaline', source: 'model_decode', conflict: null })
    expect(result.attributesComplete).toBe(true)
  })

  it('takes the chemistry from the product line or the size code when nothing states it', () => {
    const coppertop = normalizeProduct(input({ title: 'Coppertop AA Battery (8-Pack)', brandRaw: 'Duracell', modelRaw: null }))
    expect(coppertop.attributes.chemistry).toEqual({ value: 'alkaline', source: 'product_line', conflict: null })
    const coin = normalizeProduct(input({ title: 'CR2016 Batteries (2-Pack)', brandRaw: 'Panasonic', modelRaw: null }))
    expect(coin.attributes.chemistry).toEqual({ value: 'lithium_primary', source: 'size_code', conflict: null })
    expect(coin.attributes.rechargeable).toEqual({ value: 'no', source: 'chemistry', conflict: null })
  })

  it('gives a product whose brand field says "Unbranded" no brand, and everything else as read', () => {
    const result = normalizeProduct(
      input({ title: '2016 Batteries (2 Pack), 3V Lithium Coin Batteries', brandRaw: 'Unbranded', modelRaw: 'E304553900', specifications: { 'Battery Size': 'CR2016', 'Number in Package': '2', 'Cell Type': 'Lithium' } }),
    )
    expect(result).toMatchObject({ inScope: true, attributesComplete: true, brandNorm: null })
    expect(result.attributes.brand).toEqual({ value: null, source: 'none', is_known: false })
    expect(result.attributes.product_line).toEqual({ value: null, source: 'none' })
    expect(result.attributes.size.value).toBe('CR2016')
    expect(result.attributes.pack_count.value).toBe(2)
  })

  it('settles a plain "lithium" with the rechargeable flag, and leaves it unknown without one', () => {
    const rechargeable = normalizeProduct(input({ title: 'AA USB Rechargeable Lithium Batteries (4-Pack)', brandRaw: null, modelRaw: null }))
    expect(rechargeable.attributes.chemistry.value).toBe('li_ion')
    expect(rechargeable.attributes.rechargeable).toEqual({ value: 'yes', source: 'title', conflict: null })

    const primary = normalizeProduct(input({ title: 'AA Lithium Non-Rechargeable Batteries (4-Pack)', brandRaw: null, modelRaw: null }))
    expect(primary.attributes.chemistry.value).toBe('lithium_primary')

    const unsaid = normalizeProduct(input({ title: 'AA Lithium Batteries (4-Pack)', brandRaw: 'Acme', modelRaw: null }))
    expect(unsaid.attributes.chemistry).toEqual({ value: 'unknown', source: 'none', conflict: null })
    expect(unsaid.attributes.rechargeable.value).toBe('unknown')
    expect(unsaid).toMatchObject({ inScope: true, attributesComplete: false, brandNorm: 'acme' })
  })

  it('reads a capacity only for a rechargeable cell', () => {
    const title = 'Power Plus Rechargeable AAA Batteries (4-Pack), 800 mAh Triple A Batteries'
    expect(normalizeProduct(input({ title, modelRaw: 'NH12BP-4' })).attributes.capacity_mah).toEqual({ value: 800, source: 'title' })
    expect(normalizeProduct(input({ title, modelRaw: null, specifications: { 'Battery Capacity (mAh)': '850' } })).attributes.capacity_mah).toEqual({ value: 850, source: 'spec_table' })
    expect(normalizeProduct(input({ title: 'Power Plus Rechargeable AAA Batteries (4-Pack)', modelRaw: null })).attributes.capacity_mah.value).toBeNull()
    expect(normalizeProduct(input({ specifications: SPEC })).attributes.capacity_mah).toEqual({ value: null, source: 'none' })
  })

  it('assumes a single cell only when no source gives any count', () => {
    const single = normalizeProduct(input({ title: 'Kidde 9-Volt Smoke Detector Replacement Batteries', brandRaw: 'Kidde', modelRaw: null }))
    expect(single.attributes.pack_count).toEqual({ value: 1, source: 'assumed_single', conflict: null })
    expect(single.packCount).toBe(1)

    const disagreeing = normalizeProduct(input({ title: 'AA Alkaline Batteries (36-Pack), 2-Pack', modelRaw: null }))
    expect(disagreeing.attributes.pack_count).toEqual({ value: null, source: 'none', conflict: null })
    expect(disagreeing).toMatchObject({ packCount: null, attributesComplete: false, inScope: true })
  })

  it('marks an assortment, by the title or by the specification table', () => {
    const byTitle = normalizeProduct(input({ title: 'Coppertop C and D Alkaline Batteries (8-Pack)', brandRaw: 'Duracell', modelRaw: null }))
    expect(byTitle.attributes.size.value).toBe('multiple')
    expect(byTitle).toMatchObject({ inScope: false, scopeReason: 'multi_size', attributesComplete: false })
    expect(byTitle.attributes.is_multi_size).toBe(true)

    const bySpec = normalizeProduct(input({ title: 'Battery Multipack', brandRaw: 'HDX', modelRaw: null, specifications: { 'Battery Size': 'AA,AAA', 'Number in Package': '52' } }))
    expect(bySpec.attributes.size).toEqual({ value: 'multiple', source: 'spec_table', conflict: null })
    expect(bySpec.scopeReason).toBe('multi_size')
  })

  it('puts a size outside the vocabulary out of scope', () => {
    const lantern = normalizeProduct(input({ title: 'MAX 6-Volt Battery (1-Pack), 6V Alkaline Battery', modelRaw: '529-1' }))
    expect(lantern.attributes.size.value).toBe('other')
    expect(lantern).toMatchObject({ inScope: false, scopeReason: 'size_outside_vocabulary' })
    const bySpec = normalizeProduct(input({ title: 'Lantern Battery', modelRaw: null, specifications: { 'Battery Size': '6V Lantern' } }))
    expect(bySpec.attributes.size).toEqual({ value: 'other', source: 'spec_table', conflict: null })
  })

  it('reads only the start of an overlong title, and stays quick on one', () => {
    const padding = 'battery charger '.repeat(20_000)
    const started = performance.now()
    const result = normalizeProduct(input({ title: `MAX AA Batteries (36-Pack), Double A Alkaline Batteries ${' x'.repeat(MAX_TITLE_LENGTH)} ${padding}` }))
    expect(performance.now() - started).toBeLessThan(500)
    // The charger words lie beyond the part that is read.
    expect(result).toMatchObject({ inScope: true, packCount: 36 })
  })

  it('keeps an unknown product in scope with nothing guessed', () => {
    const result = normalizeProduct({ title: 'Mystery Product', brandRaw: null, modelRaw: '  ', specifications: null, packQuantity: null })
    expect(result).toMatchObject({ brandNorm: null, modelNorm: null, packCount: 1, inScope: true, scopeReason: null, attributesComplete: false })
    expect(result.attributes.size).toEqual({ value: 'unknown', source: 'none', conflict: null })
    expect(result.attributes.brand).toEqual({ value: null, source: 'none', is_known: false })
    expect(result.attributes.performance_tier).toBe('unknown')
  })

  describe('what Fleet Farm names leave out (normalizer version 6)', () => {
    const normalized = (title: string, brandRaw: string, modelRaw: string | null) =>
      normalizeProduct({ title, brandRaw, modelRaw, specifications: null, packQuantity: null })

    it.each([
      // The chemistry each model number names, as Fleet Farm's own descriptions of these products state it.
      ['Energizer AAAA Miniature Batteries - 2 Pk', 'E96BP-2', 'AAAA', 'alkaline'],
      ['Energizer N 1.5V Alkaline Small Batteries - 2 Pk', 'E90BP-2', 'N', 'alkaline'],
      ['Energizer Lithium 9V Batteries - 2 Pk', 'L522BP-2', '9V', 'lithium_primary'],
    ])('%s (%s) is complete: %s, %s', (title, model, size, chemistry) => {
      const result = normalized(title, 'Energizer', model)
      expect([result.attributes.size.value, result.attributes.chemistry.value, result.attributesComplete]).toEqual([size, chemistry, true])
    })

    it('reads Duracell Rechargeable as the line, and the line as NiMH', () => {
      const result = normalized('Duracell Rechargeable AA Batteries - 4 Pk', 'Duracell', '66155')
      expect(result.attributes.product_line.value).toBe('rechargeable')
      expect(result.attributes.chemistry).toEqual({ value: 'nimh', source: 'product_line', conflict: null })
      expect(result.attributesComplete).toBe(true)
    })

    it('reads a silver oxide watch cell and a 1216 coin cell as complete, and both as cells we compare', () => {
      const watch = normalized('Energizer 377 Silver Oxide Button Cell Battery - 1 Pk', 'Energizer', '377BPZ')
      expect([watch.attributes.size.value, watch.attributes.chemistry.value, watch.inScope, watch.attributesComplete]).toEqual(['SR626', 'silver_oxide', true, true])
      const coin = normalized('Energizer 1216 Lithium Coin Battery - 1 Pk', 'Energizer', 'ECR1216BP')
      expect([coin.attributes.size.value, coin.attributes.chemistry.value, coin.inScope, coin.attributesComplete]).toEqual(['CR1216', 'lithium_primary', true, true])
    })

    it.each(['Moonrays', 'Streamlight', 'Heath Zenith', 'Hot Shot'])('knows %s as a brand', (brand) => {
      expect(normalized(`${brand} AA Batteries`, brand, null).attributes.brand.is_known).toBe(true)
    })
  })
})

