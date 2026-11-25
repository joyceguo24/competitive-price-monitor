import { z } from 'zod'
import { parseCsv } from '@/core/csv/csv'
import { normalizeGtin } from '@/core/gtin/gtin'
import { centsFromDecimalString } from '@/core/money/money'
import type { PriceFact } from '@/core/prices/price-fact'

/**
 * Reads the hand-entered Lowe's price sheet (design doc 5.1 and 13;
 * REQUIREMENTS 4.1). Pure: text in, valid rows and row-level errors out.
 *
 * A person typed this file, so every cell is checked, and a row with any
 * problem is reported with its line and column and left out. Nothing is
 * repaired or guessed: a slipped decimal accepted here becomes a wrong
 * recommendation later.
 */

/**
 * The version of this reader, stored with every price it produces. A sheet that was imported is not
 * read again when this is raised: sheets are skipped by content, so re-reading old ones needs a step of its own.
 */
export const LOWES_SHEET_EXTRACTOR_VERSION = 1

export const PRICE_SHEET_COLUMNS = [
  'observed_date',
  'store_number',
  'item_number',
  'product_url',
  'title',
  'brand',
  'model_number',
  'upc',
  'price',
  'was_price',
  'in_stock',
] as const
export type SheetColumn = (typeof PRICE_SHEET_COLUMNS)[number]

export type SheetOptions = Readonly<{
  /** The store the retailer is pinned to. A row for any other store is rejected. */
  storeNumber: string
  /** Whether made-up rows (item numbers starting `SIM-`) may be read. Never true for the real import folder. */
  allowSimulated: boolean
  /** Today as YYYY-MM-DD. A price cannot have been read on a later date. */
  today: string
  /** A price outside these bounds is far more likely a typing slip than a battery price. */
  minPriceCents: number
  maxPriceCents: number
  maxRows: number
}>

export type SheetRow = Readonly<{
  /** The line of the file the row is on, counting the header as line 1. */
  line: number
  externalId: string
  /** The date the price was read, as entered (YYYY-MM-DD). */
  observedOn: string
  /** Noon UTC on that date: the same calendar day in every US time zone. */
  observedAt: number
  title: string
  url: string
  brandRaw: string | null
  modelRaw: string | null
  /** GTIN-14, or null when the cell is empty. */
  upc: string | null
  /** True for a made-up development row. Results that include one must say so. */
  isSimulated: boolean
  price: PriceFact
}>

export type RowErrorCode =
  | 'wrong_column_count'
  | 'missing_value'
  | 'too_long'
  | 'bad_date'
  | 'future_date'
  | 'wrong_store'
  | 'bad_item_number'
  | 'simulated_not_allowed'
  | 'real_row_in_simulated_sheet'
  | 'hidden_characters'
  | 'bad_url'
  | 'bad_upc'
  | 'bad_price'
  | 'price_out_of_bounds'
  | 'bad_was_price'
  | 'bad_in_stock'
  | 'duplicate_row'

export type RowError = Readonly<{ line: number; column: SheetColumn | null; code: RowErrorCode; message: string }>

export type PriceSheet = Readonly<{ rows: readonly SheetRow[]; errors: readonly RowError[] }>

export type SheetFailureCode = 'malformed_quotes' | 'no_header' | 'wrong_columns' | 'too_many_rows'

export type SheetResult =
  | Readonly<{ ok: true; sheet: PriceSheet }>
  | Readonly<{ ok: false; code: SheetFailureCode; detail: string }>

const LIMITS = Object.freeze({ title: 300, short: 100, link: 2_000, headerEcho: 40, headerNamesEchoed: 10 })
/** Control characters, and the marks that reverse the direction text is shown in: text that would not look like what it is. */
const HIDDEN_CHARACTERS = /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const REAL_ITEM = /^\d{1,12}$/
const SIMULATED_ITEM = /^SIM-\d{1,8}$/
const REAL_HOSTS: readonly string[] = ['www.lowes.com', 'lowes.com']
/** Reserved so it can never resolve: simulated links cannot open a real page. */
const SIMULATED_HOST_SUFFIX = '.invalid'
const STOCK_WORDS: Readonly<Record<string, PriceFact['availability']>> = { yes: 'in_stock', no: 'out_of_stock' }
const NOON_UTC_HOUR = 12

type Flag = (code: RowErrorCode, message: string) => never

/** The first thing wrong with a cell. Reading the cell stops there. */
class CellProblem extends Error {
  readonly code: RowErrorCode

  constructor(code: RowErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

const flag: Flag = (code, message) => {
  throw new CellProblem(code, message)
}

/** A cell reader as a schema: the cell is trimmed, and its first problem becomes an issue on its column. */
const cell = <T>(read: (text: string, flag: Flag) => T) =>
  z.string().transform((raw, ctx) => {
    try {
      return read(raw.trim(), flag)
    } catch (error) {
      if (!(error instanceof CellProblem)) throw error
      ctx.addIssue({ code: 'custom', message: error.message, params: { code: error.code } })
      return z.NEVER
    }
  })

const required = (text: string, flag: Flag, limit: number): string => {
  if (text === '') return flag('missing_value', 'This cell is empty')
  if (HIDDEN_CHARACTERS.test(text)) return flag('hidden_characters', 'This cell holds a character that cannot be seen. Type it again')
  return text.length > limit ? flag('too_long', `Longer than ${limit} characters`) : text
}

const optional = (text: string, flag: Flag, limit: number): string | null => (text === '' ? null : required(text, flag, limit))

function readDate(text: string, flag: Flag, today: string): Readonly<{ observedOn: string; observedAt: number }> {
  const match = ISO_DATE.exec(required(text, flag, LIMITS.short))
  if (match === null) return flag('bad_date', 'Write the date as YYYY-MM-DD, for example 2026-11-24')
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const observedAt = Date.UTC(year, month - 1, day, NOON_UTC_HOUR)
  const date = new Date(observedAt)
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return flag('bad_date', 'This date does not exist')
  }
  return text > today ? flag('future_date', `This date is after today (${today})`) : { observedOn: text, observedAt }
}

function readMoney(text: string, flag: Flag, options: SheetOptions): number {
  let cents: number
  try {
    cents = centsFromDecimalString(text)
  } catch {
    return flag('bad_price', 'Write the price as dollars and cents, for example 16.98')
  }
  const isPlausible = cents >= options.minPriceCents && cents <= options.maxPriceCents
  return isPlausible ? cents : flag('price_out_of_bounds', 'This price is outside the range a battery sells for. Check the decimal point')
}

function readUrl(text: string, flag: Flag): URL {
  const link = required(text, flag, LIMITS.link)
  const url = URL.canParse(link) ? new URL(link) : null
  const isPlain = url !== null && url.protocol === 'https:' && url.port === ''
  return isPlain ? url : flag('bad_url', 'This must be a full https:// link')
}

const rowSchema = (options: SheetOptions) =>
  z.object({
    observed_date: cell((text, flag) => readDate(text, flag, options.today)),
    store_number: cell((text, flag) =>
      required(text, flag, LIMITS.short) === options.storeNumber
        ? text
        : flag('wrong_store', `This row is for another store. This sheet must be for store ${options.storeNumber}`),
    ),
    item_number: cell((text, flag) =>
      REAL_ITEM.test(required(text, flag, LIMITS.short)) || SIMULATED_ITEM.test(text)
        ? text
        : flag('bad_item_number', 'An item number is digits only'),
    ),
    product_url: cell(readUrl),
    title: cell((text, flag) => required(text, flag, LIMITS.title)),
    brand: cell((text, flag) => optional(text, flag, LIMITS.short)),
    model_number: cell((text, flag) => optional(text, flag, LIMITS.short)),
    upc: cell((text, flag) => {
      if (text === '') return null
      const gtin = normalizeGtin(text)
      return gtin.ok ? gtin.gtin14 : flag('bad_upc', 'This is not a valid barcode number. Check the digits, or leave the cell empty')
    }),
    price: cell((text, flag) => readMoney(required(text, flag, LIMITS.short), flag, options)),
    was_price: cell((text, flag) => (text === '' ? null : readMoney(text, flag, options))),
    in_stock: cell((text, flag) => STOCK_WORDS[required(text, flag, LIMITS.short).toLowerCase()] ?? flag('bad_in_stock', 'Write yes or no')),
  })

type Cells = z.output<ReturnType<typeof rowSchema>>
type RowRead = Readonly<{ row: SheetRow }> | Readonly<{ errors: readonly RowError[] }>

const isColumn = (value: unknown): value is SheetColumn => (PRICE_SHEET_COLUMNS as readonly unknown[]).includes(value)

/** The checks that need more than one cell. */
function crossCheck(line: number, cells: Cells, options: SheetOptions): readonly RowError[] {
  const isSimulated = SIMULATED_ITEM.test(cells.item_number)
  const host = cells.product_url.hostname
  const isHostRight = isSimulated ? host.endsWith(SIMULATED_HOST_SUFFIX) : REAL_HOSTS.includes(host)
  const problems: readonly (RowError | null)[] = [
    isSimulated && !options.allowSimulated
      ? { line, column: 'item_number', code: 'simulated_not_allowed', message: 'This is a made-up development row and cannot be imported here' }
      : null,
    // The made-up sheet holds made-up rows only: a real-looking row in it would be stored as a real price.
    !isSimulated && options.allowSimulated
      ? { line, column: 'item_number', code: 'real_row_in_simulated_sheet', message: 'The simulated sheet takes only item numbers that start with SIM-' }
      : null,
    isHostRight ? null : { line, column: 'product_url', code: 'bad_url', message: 'This link is not a lowes.com product page' },
    cells.was_price !== null && cells.was_price <= cells.price
      ? { line, column: 'was_price', code: 'bad_was_price', message: 'The earlier price must be higher than the price. Leave it empty if there is no sale' }
      : null,
  ]
  return problems.filter((problem): problem is RowError => problem !== null)
}

const toRow = (line: number, cells: Cells): SheetRow => ({
  line,
  externalId: cells.item_number,
  ...cells.observed_date,
  title: cells.title,
  url: `${cells.product_url.origin}${cells.product_url.pathname}`,
  brandRaw: cells.brand,
  modelRaw: cells.model_number,
  upc: cells.upc,
  isSimulated: SIMULATED_ITEM.test(cells.item_number),
  price: {
    priceStatus: 'ok',
    priceCents: cells.price,
    regularPriceCents: cells.was_price,
    isPromo: cells.was_price !== null,
    promoText: null,
    availability: cells.in_stock,
  },
})

type RowSchema = ReturnType<typeof rowSchema>
type RowContext = Readonly<{ header: readonly SheetColumn[]; options: SheetOptions; schema: RowSchema }>

function readRow(line: number, fields: readonly string[], { header, options, schema }: RowContext): RowRead {
  if (fields.length !== header.length) {
    const message = `This row has ${fields.length} cells; the header has ${header.length}`
    return { errors: [{ line, column: null, code: 'wrong_column_count', message }] }
  }
  const parsed = schema.safeParse(Object.fromEntries(header.map((column, index) => [column, fields[index]])))
  if (!parsed.success) {
    return {
      errors: parsed.error.issues.map((issue) => {
        const column = issue.path[0]
        const code = issue.code === 'custom' ? (issue.params?.code as RowErrorCode | undefined) : undefined
        return { line, column: isColumn(column) ? column : null, code: code ?? 'missing_value', message: issue.message }
      }),
    }
  }
  const problems = crossCheck(line, parsed.data, options)
  return problems.length > 0 ? { errors: problems } : { row: toRow(line, parsed.data) }
}

/** The header as column names, or the reason it does not fit. Columns may be in any order. */
function readHeader(fields: readonly string[]): readonly SheetColumn[] | string {
  const names = fields.map((name) => name.trim().toLowerCase())
  const missing = PRICE_SHEET_COLUMNS.filter((column) => !names.includes(column))
  const unexpected = names.filter((name, index) => !isColumn(name) || names.indexOf(name) !== index)
  if (missing.length === 0 && unexpected.length === 0) return names.filter(isColumn)
  const echo = unexpected.slice(0, LIMITS.headerNamesEchoed).map((name) => JSON.stringify(name.slice(0, LIMITS.headerEcho)))
  const more = unexpected.length > echo.length ? ` and ${unexpected.length - echo.length} more` : ''
  return [missing.length > 0 ? `Missing: ${missing.join(', ')}` : '', echo.length > 0 ? `Not expected: ${echo.join(', ')}${more}` : '']
    .filter((part) => part !== '')
    .join('. ')
}

/** A later row for the same item and date as an earlier one is a duplicate, whatever it says. */
function splitDuplicates(rows: readonly SheetRow[]): PriceSheet {
  const firstLine = new Map<string, number>()
  const keyOf = (row: SheetRow): string => `${row.externalId}\n${row.observedOn}`
  rows.forEach((row) => {
    if (!firstLine.has(keyOf(row))) firstLine.set(keyOf(row), row.line)
  })
  const isFirst = (row: SheetRow): boolean => firstLine.get(keyOf(row)) === row.line
  return {
    rows: rows.filter(isFirst),
    errors: rows
      .filter((row) => !isFirst(row))
      .map((row) => ({
        line: row.line,
        column: 'item_number' as const,
        code: 'duplicate_row' as const,
        message: `Same item and date as line ${firstLine.get(keyOf(row))}`,
      })),
  }
}

export function extractPriceSheet(text: string, options: SheetOptions): SheetResult {
  // One more than the limit is enough to know the sheet is too long: the rest is never read.
  const csv = parseCsv(text, options.maxRows + 1)
  if (!csv.ok) return { ok: false, code: 'malformed_quotes', detail: `A quotation mark is out of place on line ${csv.line}` }
  const [first, ...records] = csv.records
  if (first === undefined) return { ok: false, code: 'no_header', detail: 'The file is empty' }
  const header = readHeader(first.fields)
  if (typeof header === 'string') return { ok: false, code: 'wrong_columns', detail: header }
  if (records.length > options.maxRows) {
    return { ok: false, code: 'too_many_rows', detail: `The file has more than ${options.maxRows} rows, the most allowed` }
  }
  const context = { header, options, schema: rowSchema(options) }
  const reads = records.map((record) => readRow(record.line, record.fields, context))
  const unique = splitDuplicates(reads.flatMap((read) => ('row' in read ? [read.row] : [])))
  const errors = [...reads.flatMap((read) => ('errors' in read ? read.errors : [])), ...unique.errors]
  return { ok: true, sheet: { rows: unique.rows, errors: errors.toSorted((left, right) => left.line - right.line) } }
}
