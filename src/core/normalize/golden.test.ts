import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { normalizeProduct } from './normalize'

/**
 * Every product title collected so far (Home Depot on 24 and 25 November
 * 2026, the made-up Lowe's sheet, and Fleet Farm's 150 battery pages of
 * 4 December 2026), with the scope, size, pack count, chemistry and line the
 * normalizer gave it. The in-scope rows were read against their titles by
 * hand before they were written.
 *
 * A rule or dictionary change that moves any row fails here. If the move is
 * right, correct the row, and bump NORMALIZER_VERSION.
 */
const GOLDEN = path.join(process.cwd(), 'tests/fixtures/normalize/golden.tsv')

type GoldenRow = Readonly<{ retailer: string; brandRaw: string; modelRaw: string; title: string; expected: string }>

const rows: readonly GoldenRow[] = readFileSync(GOLDEN, 'utf8')
  .split('\n')
  .slice(1)
  .filter((line) => line !== '')
  .map((line) => {
    const [retailer = '', brandRaw = '', modelRaw = '', title = '', ...expected] = line.split('\t')
    return { retailer, brandRaw, modelRaw, title, expected: expected.join(' | ') }
  })

const normalized = (row: GoldenRow) =>
  normalizeProduct({ title: row.title, brandRaw: row.brandRaw === '' ? null : row.brandRaw, modelRaw: row.modelRaw === '' ? null : row.modelRaw, specifications: null, packQuantity: null })

const describeResult = (row: GoldenRow): string => {
  const result = normalized(row)
  const { size, pack_count: packCount, chemistry, rechargeable, product_line: line } = result.attributes
  return [result.scopeReason ?? 'in_scope', size.value, `${packCount.value ?? 'unknown'}`, packCount.source, chemistry.value, rechargeable.value, line.value ?? ''].join(' | ')
}

describe('the collected titles', () => {
  it('has every collected product', () => {
    expect(rows.length).toBeGreaterThan(500)
  })

  it.each(rows.map((row) => [row.title, row] as const))('%s', (_title, row) => {
    expect(describeResult(row)).toBe(row.expected)
  })

  it.each(['homedepot', 'lowes', 'fleetfarm'])('gives at least 95 in 100 in-scope %s products complete attributes from the title alone', (retailer) => {
    const inScope = rows
      .filter((row) => row.retailer === retailer)
      .map(normalized)
      .filter((result) => result.inScope)
    const complete = inScope.filter((result) => result.attributesComplete)
    expect(inScope.length).toBeGreaterThan(50)
    expect(complete.length / inScope.length).toBeGreaterThanOrEqual(0.95)
  })

  it('is deterministic: the same input gives the same record', () => {
    for (const row of rows.slice(0, 50)) expect(normalized(row)).toEqual(normalized(row))
  })
})
