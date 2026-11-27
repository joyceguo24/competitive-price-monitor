import { describe, expect, it } from 'vitest'
import { COST_FILE_HEADER, costFileLines, parseCostFile, type CostFileRow } from './cost-file'

const MAX_ROWS = 100
const GENERATED_AT = Date.UTC(2026, 10, 27, 9, 30, 0)

const row = (overrides: Partial<CostFileRow> = {}): CostFileRow => ({
  itemNumber: 'SIM-0001',
  title: 'Energizer MAX AA, 8-pack',
  basisPriceCents: 1_898,
  unitCostCents: 1_233,
  weeklyUnits: 21,
  seed: 20_261_124,
  generatedAt: GENERATED_AT,
  ...overrides,
})

const fileOf = (...lines: readonly string[]): string => [COST_FILE_HEADER, ...lines].join('\n')

describe('costFileLines and parseCostFile', () => {
  it('writes money as plain dollars and the time as ISO text', () => {
    expect(costFileLines([row()])).toBe('SIM-0001,"Energizer MAX AA, 8-pack",18.98,12.33,21,20261124,2026-11-27T09:30:00.000Z\n')
  })

  it('reads back what it wrote', () => {
    const rows = [row(), row({ itemNumber: 'SIM-0002', title: 'The "long life" cell', unitCostCents: 5, weeklyUnits: 0 })]
    expect(parseCostFile(`${COST_FILE_HEADER}\n${costFileLines(rows)}`, MAX_ROWS)).toEqual({ ok: true, rows })
  })

  it('marks a title that looks like a formula as text; the title is for the reader of the file and is never loaded', () => {
    const parsed = parseCostFile(`${COST_FILE_HEADER}\n${costFileLines([row({ title: '=SUM(A1:A9)' })])}`, MAX_ROWS)
    expect(parsed).toEqual({ ok: true, rows: [row({ title: "'=SUM(A1:A9)" })] })
  })

  it('reads back an item number that had to be marked as text, so the next run finds its line', () => {
    const rows = [row({ itemNumber: '+1234' }), row({ itemNumber: '-ABC' })]
    const text = `${COST_FILE_HEADER}\n${costFileLines(rows)}`
    expect(text).toContain("\n'+1234,")
    expect(parseCostFile(text, MAX_ROWS)).toEqual({ ok: true, rows })
  })

  it('accepts a file with only its header', () => {
    expect(parseCostFile(`${COST_FILE_HEADER}\n`, MAX_ROWS)).toEqual({ ok: true, rows: [] })
  })

  it('takes a hand-edited cost: spaces, a dollar sign, a whole number', () => {
    const parsed = parseCostFile(fileOf('SIM-0001,AA 8-pack, 18.98 ,$12,21,20261124,2026-11-27T09:30:00.000Z'), MAX_ROWS)
    expect(parsed).toMatchObject({ ok: true, rows: [{ itemNumber: 'SIM-0001', basisPriceCents: 1_898, unitCostCents: 1_200 }] })
  })

  it('refuses a file whose first line is not the header', () => {
    expect(parseCostFile('item,cost\nSIM-0001,12.33', MAX_ROWS)).toEqual({ ok: false, code: 'wrong_header', line: 1, problems: [] })
    expect(parseCostFile('', MAX_ROWS)).toEqual({ ok: false, code: 'wrong_header', line: 1, problems: [] })
  })

  it('refuses broken quoting, with the line', () => {
    expect(parseCostFile(fileOf('SIM-0001,"AA 8-pack,18.98,12.33,21,20261124,2026-11-27T09:30:00.000Z'), MAX_ROWS)).toEqual({ ok: false, code: 'malformed_quotes', line: 2, problems: [] })
  })

  it('refuses a file longer than the limit', () => {
    const lines = Array.from({ length: 4 }, (_, index) => `SIM-${index},AA,18.98,12.33,21,1,2026-11-27T09:30:00.000Z`)
    expect(parseCostFile(fileOf(...lines), 3)).toEqual({ ok: false, code: 'too_many_rows', line: null, problems: [] })
  })

  it('names every bad row and loads none of the file', () => {
    const parsed = parseCostFile(
      fileOf(
        'SIM-0001,AA,18.98,12.33,21,20261124,2026-11-27T09:30:00.000Z',
        ',AA,18.98,12.33,21,20261124,2026-11-27T09:30:00.000Z',
        'SIM-0003,AA,free,12.33,21,20261124,2026-11-27T09:30:00.000Z',
        'SIM-0004,AA,18.98,0,21,20261124,2026-11-27T09:30:00.000Z',
        'SIM-0005,AA,18.98,12.33,-1,20261124,2026-11-27T09:30:00.000Z',
        'SIM-0006,AA,18.98,12.33,2.5,20261124,2026-11-27T09:30:00.000Z',
        'SIM-0007,AA,18.98,12.33,21,seed,2026-11-27T09:30:00.000Z',
        'SIM-0008,AA,18.98,12.33,21,20261124,yesterday',
        'SIM-0009,AA,18.98,12.33',
        'SIM-0001,AA,18.98,12.33,21,20261124,2026-11-27T09:30:00.000Z',
      ),
      MAX_ROWS,
    )
    expect(parsed).toEqual({
      ok: false,
      code: 'bad_rows',
      line: null,
      problems: [
        { line: 3, code: 'no_item_number' },
        { line: 4, code: 'bad_basis_price' },
        { line: 5, code: 'bad_unit_cost' },
        { line: 6, code: 'bad_weekly_units' },
        { line: 7, code: 'bad_weekly_units' },
        { line: 8, code: 'bad_seed' },
        { line: 9, code: 'bad_date' },
        { line: 10, code: 'wrong_column_count' },
        { line: 11, code: 'duplicate_item' },
      ],
    })
  })

  it('skips blank lines', () => {
    const parsed = parseCostFile(fileOf('', 'SIM-0001,AA,18.98,12.33,21,20261124,2026-11-27T09:30:00.000Z', ''), MAX_ROWS)
    expect(parsed).toMatchObject({ ok: true, rows: [{ itemNumber: 'SIM-0001' }] })
  })
})
