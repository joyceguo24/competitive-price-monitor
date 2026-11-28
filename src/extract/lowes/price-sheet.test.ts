import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { extractPriceSheet, PRICE_SHEET_COLUMNS, type PriceSheet, type SheetOptions, type SheetResult } from './price-sheet'

const OPTIONS: SheetOptions = {
  storeNumber: '1234',
  allowSimulated: false,
  today: '2026-11-24',
  minPriceCents: 50,
  maxPriceCents: 50_000,
  maxRows: 1_000,
}
const HEADER = PRICE_SHEET_COLUMNS.join(',')
const GOOD = {
  observed_date: '2026-11-24',
  store_number: '1234',
  item_number: '5001234',
  product_url: 'https://www.lowes.com/pd/Energizer-MAX-AA-36-Pack/5001234?store=1234',
  title: 'Energizer MAX Alkaline AA Batteries (36-Pack)',
  brand: 'Energizer',
  model_number: 'E91SBP36H',
  upc: '039800068194',
  price: '16.98',
  was_price: '21.98',
  in_stock: 'yes',
}
type Cells = Partial<Record<(typeof PRICE_SHEET_COLUMNS)[number], string>>

const line = (cells: Cells = {}): string =>
  PRICE_SHEET_COLUMNS.map((column) => ({ ...GOOD, ...cells })[column])
    .map((value) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value))
    .join(',')
const file = (...rows: Cells[]): string => [HEADER, ...rows.map(line)].join('\n')
const sheet = (result: SheetResult): PriceSheet => {
  if (!result.ok) throw new Error(`refused: ${result.code}: ${result.detail}`)
  return result.sheet
}
const read = (text: string, options: Partial<SheetOptions> = {}) => sheet(extractPriceSheet(text, { ...OPTIONS, ...options }))

describe("Lowe's price sheet", () => {
  it('reads a good row into a product, a price in cents and where it stood', () => {
    const { rows, errors } = read(file({}))
    expect(errors).toEqual([])
    expect(rows).toEqual([
      {
        line: 2,
        externalId: '5001234',
        observedOn: '2026-11-24',
        observedAt: Date.UTC(2026, 10, 24, 12),
        title: 'Energizer MAX Alkaline AA Batteries (36-Pack)',
        url: 'https://www.lowes.com/pd/Energizer-MAX-AA-36-Pack/5001234',
        brandRaw: 'Energizer',
        modelRaw: 'E91SBP36H',
        upc: '00039800068194',
        isSimulated: false,
        price: { priceStatus: 'ok', priceCents: 1698, regularPriceCents: 2198, isPromo: true, promoText: null, availability: 'in_stock' },
      },
    ])
  })

  it('accepts empty optional cells, a dollar sign, a whole-dollar price and "No"', () => {
    const [row] = read(file({ brand: '', model_number: ' ', upc: '', was_price: '', price: '$9', in_stock: 'No' })).rows
    expect(row).toMatchObject({
      brandRaw: null,
      modelRaw: null,
      upc: null,
      price: { priceCents: 900, regularPriceCents: null, isPromo: false, availability: 'out_of_stock' },
    })
  })

  it('reads columns in any order, with a byte order mark, Windows line endings and quoted titles', () => {
    const reversed = [...PRICE_SHEET_COLUMNS].reverse()
    const cells = { ...GOOD, title: 'Duracell 9V "Coppertop", 2-Pack' }
    const row = reversed.map((column) => (column === 'title' ? `"${cells.title.replaceAll('"', '""')}"` : cells[column])).join(',')
    const { rows, errors } = read(`﻿${reversed.map((name) => name.toUpperCase()).join(',')}\r\n${row}\r\n`)
    expect(errors).toEqual([])
    expect(rows[0]).toMatchObject({ title: 'Duracell 9V "Coppertop", 2-Pack', externalId: '5001234' })
  })

  it('reads the template with no rows, and the simulated sheet only where simulated rows are allowed', () => {
    expect(read(readFileSync('data/lowes-batteries-template.csv', 'utf8'))).toEqual({ rows: [], errors: [] })
    const simulated = readFileSync('data/simulated/lowes-batteries-simulated.csv', 'utf8')
    // Read on the newest of its dates: a date after the day of reading is refused.
    const allowed = read(simulated, { storeNumber: 'SIM-0000', allowSimulated: true, today: '2026-11-27' })
    expect(allowed.errors).toEqual([])
    // Three dates of the same 77 products.
    const on = (date: string) => allowed.rows.filter((row) => row.observedOn === date)
    expect(allowed.rows).toHaveLength(231)
    expect(['2026-11-17', '2026-11-24', '2026-11-27'].map((date) => new Set(on(date).map((row) => row.externalId)).size)).toEqual([77, 77, 77])
    expect(new Set(allowed.rows.map((row) => row.externalId)).size).toBe(77)
    expect(allowed.rows.every((row) => row.isSimulated && row.url.startsWith('https://simulated.invalid/'))).toBe(true)
    // On sale: none, then 7, then 10 (4 of the 7 go on, 3 end, 6 begin). Out of stock: none, then 4, then 4 (2 back, 2 new).
    expect(['2026-11-17', '2026-11-24', '2026-11-27'].map((date) => on(date).filter((row) => row.price.isPromo).length)).toEqual([0, 7, 10])
    expect(['2026-11-17', '2026-11-24', '2026-11-27'].map((date) => on(date).filter((row) => row.price.availability === 'out_of_stock').length)).toEqual([0, 4, 4])

    const refused = read(simulated, { storeNumber: 'SIM-0000', today: '2026-11-27' })
    expect(refused.rows).toEqual([])
    expect(refused.errors).toHaveLength(231)
    expect(refused.errors[0]).toMatchObject({ line: 2, column: 'item_number', code: 'simulated_not_allowed' })
  })

  it.each<[Cells, string, string]>([
    [{ observed_date: '11/24/2026' }, 'observed_date', 'bad_date'],
    [{ observed_date: '2026-02-30' }, 'observed_date', 'bad_date'],
    [{ observed_date: '2026-11-25' }, 'observed_date', 'future_date'],
    [{ observed_date: '' }, 'observed_date', 'missing_value'],
    [{ store_number: '9999' }, 'store_number', 'wrong_store'],
    [{ store_number: '' }, 'store_number', 'missing_value'],
    [{ item_number: 'AB-12' }, 'item_number', 'bad_item_number'],
    [{ item_number: 'SIM-0001', product_url: 'https://simulated.invalid/x' }, 'item_number', 'simulated_not_allowed'],
    [{ product_url: 'www.lowes.com/pd/1' }, 'product_url', 'bad_url'],
    [{ product_url: 'http://www.lowes.com/pd/1' }, 'product_url', 'bad_url'],
    [{ product_url: 'https://www.homedepot.com/p/1' }, 'product_url', 'bad_url'],
    [{ product_url: 'https://www.lowes.com.evil.example/pd/1' }, 'product_url', 'bad_url'],
    [{ product_url: 'javascript:alert(1)' }, 'product_url', 'bad_url'],
    [{ title: '' }, 'title', 'missing_value'],
    [{ title: 'x'.repeat(301) }, 'title', 'too_long'],
    [{ brand: 'y'.repeat(101) }, 'brand', 'too_long'],
    [{ upc: '039800068195' }, 'upc', 'bad_upc'],
    [{ upc: 'n/a' }, 'upc', 'bad_upc'],
    [{ price: '' }, 'price', 'missing_value'],
    [{ price: 'sixteen' }, 'price', 'bad_price'],
    [{ price: '16.985' }, 'price', 'bad_price'],
    [{ price: '-16.98' }, 'price', 'bad_price'],
    [{ price: '1698', was_price: '' }, 'price', 'price_out_of_bounds'],
    [{ price: '0.17', was_price: '' }, 'price', 'price_out_of_bounds'],
    [{ was_price: '16.98' }, 'was_price', 'bad_was_price'],
    [{ was_price: '12.00' }, 'was_price', 'bad_was_price'],
    [{ was_price: 'sale' }, 'was_price', 'bad_price'],
    [{ in_stock: '' }, 'in_stock', 'missing_value'],
    [{ in_stock: 'maybe' }, 'in_stock', 'bad_in_stock'],
  ])('reports and leaves out a row with %j', (cells, column, code) => {
    const { rows, errors } = read(file({}, { item_number: '5009999', ...cells }))
    expect(rows.map((row) => row.line)).toEqual([2])
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatchObject({ line: 3, column, code })
    expect(errors[0].message.length).toBeGreaterThan(5)
  })

  it('accepts a simulated row only with a link that cannot open a real page', () => {
    const options = { allowSimulated: true }
    const fake = { item_number: 'SIM-0001', product_url: 'https://simulated.invalid/lowes/pd/SIM-0001' }
    expect(read(file(fake), options).rows[0]).toMatchObject({ isSimulated: true, externalId: 'SIM-0001' })
    expect(read(file({ ...fake, product_url: GOOD.product_url }), options).errors[0]).toMatchObject({ column: 'product_url', code: 'bad_url' })
    expect(read(file({ product_url: fake.product_url }), options).errors).toContainEqual(expect.objectContaining({ column: 'product_url', code: 'bad_url' }))
  })

  it('takes only made-up rows in the simulated sheet: a real-looking row there would be stored as a real price', () => {
    const options = { allowSimulated: true, storeNumber: 'SIM-0000' }
    const { rows, errors } = read(file({ store_number: 'SIM-0000' }), options)
    expect(rows).toEqual([])
    expect(errors).toEqual([
      { line: 2, column: 'item_number', code: 'real_row_in_simulated_sheet', message: 'The simulated sheet takes only item numbers that start with SIM-' },
    ])
  })

  it('refuses a link with a port, and text with a character that cannot be seen', () => {
    expect(read(file({ product_url: 'https://www.lowes.com:8443/pd/1' })).errors).toMatchObject([{ column: 'product_url', code: 'bad_url' }])
    for (const hidden of ['\u202E', '\u0000', '\u2066', '\u0007']) {
      expect(read(file({ title: `Energizer${hidden}AA` })).errors).toMatchObject([{ line: 2, column: 'title', code: 'hidden_characters' }])
    }
    // Accents, symbols and other alphabets are ordinary text.
    expect(read(file({ title: 'Piles AA « Énergie » ½ 電池 ™' })).rows).toHaveLength(1)
  })

  it('reports every problem in a row, each with its column', () => {
    const { rows, errors } = read(file({ observed_date: 'yesterday', price: 'x', in_stock: '?', upc: '1' }))
    expect(rows).toEqual([])
    expect(errors.map((error) => [error.line, error.column, error.code])).toEqual([
      [2, 'observed_date', 'bad_date'],
      [2, 'upc', 'bad_upc'],
      [2, 'price', 'bad_price'],
      [2, 'in_stock', 'bad_in_stock'],
    ])
  })

  it('reports a row with too few or too many cells without reading it', () => {
    const { rows, errors } = read(`${HEADER}\n${line()}\n${line()},extra\n2026-11-24,1234`)
    expect(rows).toHaveLength(1)
    expect(errors).toEqual([
      { line: 3, column: null, code: 'wrong_column_count', message: 'This row has 12 cells; the header has 11' },
      { line: 4, column: null, code: 'wrong_column_count', message: 'This row has 2 cells; the header has 11' },
    ])
  })

  it('keeps the first of two rows for the same item and date, and allows the same item on another date', () => {
    const { rows, errors } = read(file({}, { price: '15.98' }, { observed_date: '2026-11-17' }, { item_number: '5009999' }))
    expect(rows.map((row) => [row.line, row.observedOn, row.price.priceCents])).toEqual([
      [2, '2026-11-24', 1698],
      [4, '2026-11-17', 1698],
      [5, '2026-11-24', 1698],
    ])
    expect(errors).toEqual([{ line: 3, column: 'item_number', code: 'duplicate_row', message: 'Same item and date as line 2' }])
  })

  it('does not call a row a duplicate of one that was itself rejected', () => {
    const { rows, errors } = read(file({ price: 'x' }, {}))
    expect(rows.map((row) => row.line)).toEqual([3])
    expect(errors.map((error) => error.code)).toEqual(['bad_price'])
  })

  it('lists errors in the order of the file', () => {
    const { errors } = read(file({}, {}, { item_number: '5000002', price: 'x' }))
    expect(errors.map((error) => [error.line, error.code])).toEqual([
      [3, 'duplicate_row'],
      [4, 'bad_price'],
    ])
  })

  it.each([
    ['', 'no_header', 'The file is empty'],
    [`${HEADER.replace('price,', 'cost,')}\n`, 'wrong_columns', 'Missing: price. Not expected: "cost"'],
    [`${HEADER},notes\n`, 'wrong_columns', 'Not expected: "notes"'],
    [`${HEADER},price\n`, 'wrong_columns', 'Not expected: "price"'],
    [`${HEADER}\n2026-11-24,1234,"5001234\n`, 'malformed_quotes', 'A quotation mark is out of place on line 2'],
  ])('refuses a file it cannot read as the sheet: %j', (text, code, detail) => {
    expect(extractPriceSheet(text, OPTIONS)).toEqual({ ok: false, code, detail })
  })

  it('refuses a file with more rows than allowed, and never echoes a long header back in full', () => {
    expect(extractPriceSheet(file({}, { item_number: '2' }, { item_number: '3' }), { ...OPTIONS, maxRows: 2 })).toEqual({
      ok: false,
      code: 'too_many_rows',
      detail: 'The file has more than 2 rows, the most allowed',
    })
    expect(extractPriceSheet(file({}, { item_number: '2' }), { ...OPTIONS, maxRows: 2 }).ok).toBe(true)
    const result = extractPriceSheet(`${HEADER},${'z'.repeat(500)}\n`, OPTIONS)
    expect(result.ok ? '' : result.detail).toHaveLength('Not expected: ""'.length + 40)
  })

  it('names only the first few columns it did not expect, however many there are', () => {
    const result = extractPriceSheet(`${HEADER}${',x'.repeat(5_000)}${','.repeat(50_000)}\n`, OPTIONS)
    const detail = result.ok ? '' : result.detail
    expect(detail.startsWith('Not expected: "x", "x"')).toBe(true)
    expect(detail.endsWith(' and 54990 more')).toBe(true)
    expect(detail.length).toBeLessThan(200)
  })

  it('stops reading a sheet that is far too long instead of reading it to the end', () => {
    const started = performance.now()
    const result = extractPriceSheet(`${HEADER}\n${'a\n'.repeat(1_000_000)}`, { ...OPTIONS, maxRows: 100 })
    expect(result).toMatchObject({ ok: false, code: 'too_many_rows' })
    expect(performance.now() - started).toBeLessThan(200)
  })
})
