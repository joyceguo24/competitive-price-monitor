import { z } from 'zod'
import { parseCsv, type CsvRecord } from '../csv/csv'
import { toCsv, withoutTextMark } from '../csv/write'
import { cents, centsFromDecimalString, decimalStringFromCents } from '../money/money'

/**
 * The simulated cost file (design doc 11): `costs.<category>.csv`. It is the
 * copy a person may edit; the table is loaded from it. The generator only
 * ever adds lines, so an edit is never overwritten.
 *
 * A file with one bad line is refused whole: half a cost file would leave
 * some margins checked against old numbers and nobody told.
 */

export const COST_FILE_COLUMNS = ['item_number', 'title', 'basis_price', 'unit_cost', 'weekly_units', 'seed', 'generated_at'] as const
export const COST_FILE_HEADER = COST_FILE_COLUMNS.join(',')

export type CostFileRow = Readonly<{
  itemNumber: string
  /** For the reader of the file only. Never loaded. */
  title: string
  basisPriceCents: number
  unitCostCents: number
  weeklyUnits: number
  seed: number
  /** Milliseconds since 1970, UTC. */
  generatedAt: number
}>

export const COST_ROW_PROBLEMS = ['wrong_column_count', 'no_item_number', 'bad_basis_price', 'bad_unit_cost', 'bad_weekly_units', 'bad_seed', 'bad_date', 'duplicate_item'] as const
export type CostRowProblemCode = (typeof COST_ROW_PROBLEMS)[number]
export type CostRowProblem = Readonly<{ line: number; code: CostRowProblemCode }>

export type CostFileFailureCode = 'malformed_quotes' | 'wrong_header' | 'too_many_rows' | 'bad_rows'

export type CostFileResult =
  | Readonly<{ ok: true; rows: readonly CostFileRow[] }>
  | Readonly<{ ok: false; code: CostFileFailureCode; line: number | null; problems: readonly CostRowProblem[] }>

const WHOLE_NUMBER = /^\d+$/

/** Text that must be a positive money amount. The message is the problem code. */
const positiveMoney = (code: CostRowProblemCode) =>
  z.string().transform((text, context) => {
    try {
      const amount = centsFromDecimalString(text)
      if (amount > 0) return amount as number
    } catch {
      // Reported below, as the row's problem.
    }
    context.addIssue({ code: 'custom', message: code })
    return z.NEVER
  })

const wholeNumber = (code: CostRowProblemCode) =>
  z.string().transform((text, context) => {
    const trimmed = text.trim()
    const value = Number(trimmed)
    if (WHOLE_NUMBER.test(trimmed) && Number.isSafeInteger(value)) return value
    context.addIssue({ code: 'custom', message: code })
    return z.NEVER
  })

const rowSchema = z.object({
  // An item number starting with a sign is written marked as text; read back, it is the item number again.
  item_number: z.string().trim().transform(withoutTextMark).pipe(z.string().trim().min(1, 'no_item_number')),
  title: z.string(),
  basis_price: positiveMoney('bad_basis_price'),
  unit_cost: positiveMoney('bad_unit_cost'),
  weekly_units: wholeNumber('bad_weekly_units'),
  seed: wholeNumber('bad_seed'),
  generated_at: z.string().transform((text, context) => {
    const time = Date.parse(text.trim())
    if (Number.isFinite(time)) return time
    context.addIssue({ code: 'custom', message: 'bad_date' })
    return z.NEVER
  }),
})

type RowRead = Readonly<{ ok: true; row: CostFileRow }> | Readonly<{ ok: false; problem: CostRowProblem }>

const isProblemCode = (text: string): text is CostRowProblemCode => (COST_ROW_PROBLEMS as readonly string[]).includes(text)

function readRow(record: CsvRecord): RowRead {
  if (record.fields.length !== COST_FILE_COLUMNS.length) return { ok: false, problem: { line: record.line, code: 'wrong_column_count' } }
  const parsed = rowSchema.safeParse(Object.fromEntries(COST_FILE_COLUMNS.map((column, index) => [column, record.fields[index]])))
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? ''
    return { ok: false, problem: { line: record.line, code: isProblemCode(message) ? message : 'wrong_column_count' } }
  }
  const { data } = parsed
  return {
    ok: true,
    row: { itemNumber: data.item_number, title: data.title, basisPriceCents: data.basis_price, unitCostCents: data.unit_cost, weeklyUnits: data.weekly_units, seed: data.seed, generatedAt: data.generated_at },
  }
}

const isBlank = (record: CsvRecord): boolean => record.fields.every((field) => field.trim() === '')
const isHeader = (record: CsvRecord | undefined): boolean =>
  record !== undefined && record.fields.length === COST_FILE_COLUMNS.length && record.fields.every((field, index) => field.trim() === COST_FILE_COLUMNS[index])

/** Reads the whole file, or refuses it with every problem found. `maxRows` bounds the data lines. */
export function parseCostFile(text: string, maxRows: number): CostFileResult {
  const failure = (code: CostFileFailureCode, line: number | null, problems: readonly CostRowProblem[] = []): CostFileResult => ({ ok: false, code, line, problems })
  const csv = parseCsv(text, maxRows + 1)
  if (!csv.ok) return failure('malformed_quotes', csv.line)
  const [header, ...records] = csv.records
  if (!isHeader(header)) return failure('wrong_header', 1)
  if (csv.isCutShort) return failure('too_many_rows', null)
  const reads = records.filter((record) => !isBlank(record)).map((record) => ({ record, read: readRow(record) }))
  const firstLineOf = new Map<string, number>()
  for (const { record, read } of reads) {
    if (read.ok && !firstLineOf.has(read.row.itemNumber)) firstLineOf.set(read.row.itemNumber, record.line)
  }
  const problems = reads.flatMap(({ record, read }): readonly CostRowProblem[] => {
    if (!read.ok) return [read.problem]
    return firstLineOf.get(read.row.itemNumber) === record.line ? [] : [{ line: record.line, code: 'duplicate_item' }]
  })
  if (problems.length > 0) return failure('bad_rows', null, problems)
  return { ok: true, rows: reads.flatMap(({ read }) => (read.ok ? [read.row] : [])) }
}

/** The lines for these rows, without the header: what the generator adds to the end of the file. */
export function costFileLines(rows: readonly CostFileRow[]): string {
  return toCsv(
    rows.map((row) => [
      row.itemNumber,
      row.title,
      decimalStringFromCents(cents(row.basisPriceCents)),
      decimalStringFromCents(cents(row.unitCostCents)),
      row.weeklyUnits,
      row.seed,
      new Date(row.generatedAt).toISOString(),
    ]),
  )
}
