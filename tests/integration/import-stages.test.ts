import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFetchTaskRepository } from '@/db/repositories/fetch-tasks'
import { createProductRepository, type Product } from '@/db/repositories/products'
import { createSheetImportRepository } from '@/db/repositories/sheet-imports'
import { priceObservations, products, sheetImportIssues, sheetImports, snapshots as snapshotTable } from '@/db/schema'
import type { ImportDeps } from '@/pipeline/stages/import-settings'
import { createImportAcquireStage } from '@/pipeline/stages/import-acquire'
import { createImportExtractStage } from '@/pipeline/stages/import-extract'
import { StageInterrupt } from '@/pipeline/stage'
import { createStageHarness, LOWES_STORE, type SheetCells, sheetText, type StageHarness } from './stage-helpers'

const DAY_MS = 24 * 60 * 60 * 1000
const SIMULATED_SHEET = 'data/simulated/lowes-batteries-simulated.csv'
/** Reading the whole made-up sheet (231 rows, each checked on its own) takes about 4 seconds alone, more under coverage on a busy machine. */
const WHOLE_SHEET_TIMEOUT_MS = 20_000
const noon = (date: string): number => Date.parse(`${date}T12:00:00Z`)

describe('price-sheet import', () => {
  let harness: StageHarness
  const db = () => harness.database.db
  const database = () => harness.database.sqlite
  const lowesProducts = () => db().select().from(products).where(eq(products.retailerId, harness.lowes.id)).all()
  const product = (item: string): Product => createProductRepository(db()).findByExternalId(harness.lowes.id, item) as Product
  const observations = () => db().select().from(priceObservations).all()
  const imports = () => db().select().from(sheetImports).all()
  const issues = () => db().select().from(sheetImportIssues).all()
  const tasks = (runId: number) => createFetchTaskRepository(db()).findByRun(runId, harness.lowes.id)
  const everything = () => ({ products: lowesProducts(), observations: observations(), imports: imports(), issues: issues(), snapshots: db().select().from(snapshotTable).all() })
  const week = (date: string, prices: Readonly<Record<string, string>>): SheetCells[] =>
    Object.entries(prices).map(([item, price]) => ({ observed_date: date, item_number: item, price }))

  /** One run's two import steps. */
  const run = async (overrides: Partial<ImportDeps> = {}) => {
    const acquireJob = harness.startJob('acquire', harness.lowes)
    const deps = harness.importDeps(overrides)
    const acquired = await createImportAcquireStage(deps)(harness.context(acquireJob))
    const extractJob = harness.jobOf(acquireJob.pipelineRunId, 'extract', harness.lowes)
    const extracted = await createImportExtractStage(deps)(harness.context(extractJob))
    return { acquired, extracted, runId: acquireJob.pipelineRunId, extractJob }
  }
  const nextRun = async (previousRunId: number, overrides: Partial<ImportDeps> = {}) => {
    harness.endRun(previousRunId)
    harness.advance(7 * DAY_MS)
    return run(overrides)
  }

  beforeEach(() => {
    harness = createStageHarness()
    harness.setStore(harness.lowes, LOWES_STORE)
  })

  afterEach(() => harness.destroy())

  it('finds nothing to do when no sheet is waiting, and lets the run go on', async () => {
    const { acquired, extracted } = await run()
    expect(acquired).toEqual({ status: 'succeeded', stats: { files_found: 0, files_new: 0, files_already_imported: 0, files_unreadable: 0 } })
    expect(extracted).toMatchObject({ status: 'succeeded', stats: { files: 0, rows_imported: 0 } })
  })

  it('imports the good rows of a sheet and reports each bad one by line and column', async () => {
    const rows: SheetCells[] = [
      { item_number: '1001', price: '16.98', was_price: '21.98', upc: '039800068194' },
      { item_number: '1002', price: 'abc' },
      { item_number: '1003', in_stock: 'no', brand: '' },
      { item_number: '1004', store_number: '9999' },
      { item_number: '1005', price: '$9' },
    ]
    harness.writeSheet('2026-11-17.csv', sheetText(rows))
    const { acquired, extracted, runId } = await run()

    expect(acquired).toMatchObject({ status: 'succeeded', stats: { files_found: 1, files_new: 1 } })
    expect(extracted).toEqual({
      status: 'partial',
      errorCode: 'rows_rejected',
      errorDetail: "2 row(s) were left out. See the run's page for each one",
      stats: { files: 1, files_refused: 0, rows_read: 5, rows_imported: 3, rows_unchanged: 0, rows_rejected: 2, rows_to_confirm: 0 },
    })
    expect(lowesProducts().map((row) => row.externalId).sort()).toEqual(['1001', '1003', '1005'])
    expect(product('1001')).toMatchObject({ title: 'Battery 1001', upc: '00039800068194', isSimulated: false, status: 'active', brandRaw: 'Energizer' })
    expect(product('1003').brandRaw).toBeNull()
    const [first] = observations().filter((row) => row.productId === product('1001').id)
    expect(first).toMatchObject({
      observedAt: noon('2026-11-17'),
      pageKind: 'listing',
      priceStatus: 'ok',
      priceCents: 1698,
      regularPriceCents: 2198,
      isPromo: true,
      availability: 'in_stock',
      storeId: LOWES_STORE,
      pipelineRunId: runId,
    })
    expect(issues().map((issue) => [issue.line, issue.columnName, issue.code, issue.severity])).toEqual([
      [3, 'price', 'bad_price', 'error'],
      [5, 'store_number', 'wrong_store', 'error'],
    ])
    expect(imports()).toMatchObject([{ fileName: '2026-11-17.csv', rowsRead: 5, rowsImported: 3, rowsRejected: 2, refusalCode: null, pipelineRunId: runId }])
    expect(product('1001')).toMatchObject({ createdAt: harness.now(), updatedAt: harness.now(), firstSeenAt: noon('2026-11-17') })
  })

  it('archives the sheet as it was saved, and never counts it as a call to a data service', async () => {
    const text = sheetText([{ item_number: '1001', title: '"Coppertop, 9V"' }])
    harness.writeSheet('week 1 (final).csv', text)
    const { runId } = await run()
    const [snapshot] = db().select().from(snapshotTable).all()
    expect(snapshot).toMatchObject({ captureMode: 'import', kind: 'listing', url: 'import:lowes/week%201%20(final).csv', retailerId: harness.lowes.id })
    expect(snapshot.path).toMatch(/^lowes\/\d{4}-\d{2}\/listing-[0-9a-f]{64}\.csv$/)
    expect(harness.snapshots.read(snapshot)).toBe(text)
    expect(tasks(runId)).toMatchObject([{ status: 'done', httpStatus: null, snapshotId: snapshot.id }])
    expect(createFetchTaskRepository(db()).countAnsweredSince(0)).toBe(0)
    expect(createFetchTaskRepository(db()).lastAnsweredAt()).toBeNull()
  })

  it('changes nothing when the same sheet is imported again, whatever it is called now', async () => {
    const text = sheetText([...week('2026-11-17', { '1001': '16.98', '1002': '8.48' }), { item_number: '1003', price: 'x' }])
    harness.writeSheet('2026-11-17.csv', text)
    const first = await run()
    const before = everything()

    const second = await nextRun(first.runId)
    expect(second.acquired).toMatchObject({ status: 'succeeded', stats: { files_found: 1, files_new: 0, files_already_imported: 1 } })
    expect(second.extracted).toMatchObject({ status: 'succeeded', stats: { files: 0, rows_imported: 0, rows_rejected: 0 } })
    expect(tasks(second.runId)).toMatchObject([{ status: 'skipped', outcomeCode: 'already_imported', snapshotId: null }])

    harness.writeSheet('renamed copy.csv', text)
    const third = await nextRun(second.runId)
    expect(third.acquired).toMatchObject({ stats: { files_found: 2, files_new: 0, files_already_imported: 2 } })
    expect(everything()).toEqual(before)
  })

  it("adds only observations for a second week's sheet", async () => {
    harness.writeSheet('week-1.csv', sheetText(week('2026-11-10', { '1001': '16.98', '1002': '8.48' })))
    const first = await run()
    const productsBefore = lowesProducts().map((row) => [row.id, row.externalId, row.firstSeenAt])

    harness.writeSheet('week-2.csv', sheetText(week('2026-11-17', { '1001': '15.98', '1002': '8.48' })))
    const second = await nextRun(first.runId)
    expect(second.extracted).toMatchObject({ status: 'succeeded', stats: { files: 1, rows_imported: 2, rows_unchanged: 0 } })
    expect(lowesProducts().map((row) => [row.id, row.externalId, row.firstSeenAt])).toEqual(productsBefore)
    expect(observations()).toHaveLength(4)
    expect(observations().every((row) => row.supersededAt === null)).toBe(true)
    expect(issues()).toEqual([])
    expect(product('1001')).toMatchObject({ lastSeenAt: noon('2026-11-17'), firstSeenAt: noon('2026-11-10') })
  })

  it('reads a sheet that keeps growing: old rows are unchanged, new dates are added', async () => {
    const weekOne = week('2026-11-10', { '1001': '16.98', '1002': '8.48' })
    harness.writeSheet('prices.csv', sheetText(weekOne))
    const first = await run()
    harness.writeSheet('prices.csv', sheetText([...weekOne, ...week('2026-11-17', { '1001': '15.98', '1002': '8.48' })]))
    const second = await nextRun(first.runId)
    expect(second.acquired).toMatchObject({ stats: { files_new: 1 } })
    expect(second.extracted).toMatchObject({ status: 'succeeded', stats: { rows_read: 4, rows_imported: 2, rows_unchanged: 2 } })
    expect(observations().map((row) => [row.productId, row.observedAt, row.priceCents]).sort()).toEqual(
      [
        [product('1001').id, noon('2026-11-10'), 1698],
        [product('1001').id, noon('2026-11-17'), 1598],
        [product('1002').id, noon('2026-11-10'), 848],
        [product('1002').id, noon('2026-11-17'), 848],
      ].sort(),
    )
    expect(db().select().from(snapshotTable).all()).toHaveLength(2)
  })

  it('lets the newest date decide a product\'s title, whatever order the rows are in', async () => {
    const rows: SheetCells[] = [
      { observed_date: '2026-11-17', item_number: '1001', title: 'New name', brand: '' },
      { observed_date: '2026-11-10', item_number: '1001', title: 'Old name', brand: 'Duracell' },
    ]
    harness.writeSheet('prices.csv', sheetText(rows))
    await run()
    expect(product('1001')).toMatchObject({ title: 'New name', brandRaw: 'Duracell', firstSeenAt: noon('2026-11-10'), lastSeenAt: noon('2026-11-17') })
    expect(observations()).toHaveLength(2)
  })

  it('takes a different price for a date already on file as a correction: the old one is kept, marked replaced, and reported', async () => {
    harness.writeSheet('prices.csv', sheetText(week('2026-11-17', { '1001': '61.98', '1002': '8.48' })))
    const first = await run()
    harness.writeSheet('prices.csv', sheetText(week('2026-11-17', { '1001': '16.98', '1002': '8.48' })))
    const second = await nextRun(first.runId)

    expect(second.extracted).toMatchObject({
      status: 'partial',
      errorCode: 'prices_to_confirm',
      errorDetail: "1 price(s) were imported and need checking. See the run's page for each one",
      stats: { rows_imported: 1, rows_unchanged: 1, rows_rejected: 0, rows_to_confirm: 1 },
    })
    const history = observations().filter((row) => row.productId === product('1001').id)
    expect(history.map((row) => [row.priceCents, row.supersededAt !== null])).toEqual([
      [6198, true],
      [1698, false],
    ])
    expect(issues()).toMatchObject([
      {
        line: 2,
        code: 'replaces_earlier_entry',
        severity: 'warning',
        message: 'Replaces what was entered earlier for 2026-11-17 ($61.98)',
        observationId: history[1].id,
        confirmedAt: null,
      },
    ])
  })

  it('writes a price that moved by more than half, and flags it for confirmation', async () => {
    harness.writeSheet('week-1.csv', sheetText(week('2026-11-10', { '1001': '16.98', '1002': '10.00' })))
    const first = await run()
    harness.writeSheet('week-2.csv', sheetText(week('2026-11-17', { '1001': '1.69', '1002': '15.00' })))
    const second = await nextRun(first.runId)

    expect(second.extracted).toMatchObject({ status: 'partial', errorCode: 'prices_to_confirm', stats: { rows_imported: 2, rows_rejected: 0, rows_to_confirm: 1 } })
    expect(imports().at(-1)).toMatchObject({ rowsFlagged: 1, storeNumber: LOWES_STORE })
    const flagged = observations().find((row) => row.priceCents === 169)
    expect(issues()).toMatchObject([
      {
        line: 2,
        columnName: 'price',
        code: 'large_price_move',
        severity: 'warning',
        message: 'The price went from $16.98 on 2026-11-10 to $1.69. Check that it was typed correctly',
        observationId: flagged?.id,
      },
    ])
    const warnings = createSheetImportRepository(db())
    expect(warnings.hasOpenWarning(flagged?.id ?? 0)).toBe(true)
    // Exactly half more is not "more than half".
    expect(warnings.hasOpenWarning(observations().find((row) => row.priceCents === 1500)?.id ?? 0)).toBe(false)
  })

  it('compares a date filled in later with the price after it, and moves back when the product was first seen', async () => {
    harness.writeSheet('week-2.csv', sheetText(week('2026-11-17', { '1001': '10.00', '1002': '10.00' })))
    const first = await run()
    harness.writeSheet('week-1.csv', sheetText(week('2026-11-10', { '1001': '100.00', '1002': '9.00' })))
    const second = await nextRun(first.runId)

    expect(second.extracted).toMatchObject({ status: 'partial', errorCode: 'prices_to_confirm', stats: { rows_imported: 2, rows_to_confirm: 1 } })
    expect(issues()).toMatchObject([
      {
        line: 2,
        code: 'large_price_move',
        severity: 'warning',
        message: 'This row says $100.00, and the price on 2026-11-17 is $10.00. Check that it was typed correctly',
      },
    ])
    expect(product('1001')).toMatchObject({ firstSeenAt: noon('2026-11-10'), lastSeenAt: noon('2026-11-17'), title: 'Battery 1001' })
  })

  it('measures a corrected price against the date before it, not against the entry it replaces', async () => {
    harness.writeSheet('week-1.csv', sheetText(week('2026-11-10', { '1001': '10.00' })))
    const first = await run()
    harness.writeSheet('week-2.csv', sheetText(week('2026-11-17', { '1001': '100.00' })))
    const second = await nextRun(first.runId)
    expect(issues().map((issue) => issue.code)).toEqual(['large_price_move'])
    harness.writeSheet('week-2.csv', sheetText(week('2026-11-17', { '1001': '10.50' })))
    const third = await nextRun(second.runId)
    expect(third.extracted).toMatchObject({ status: 'partial', errorCode: 'prices_to_confirm', stats: { rows_imported: 1, rows_to_confirm: 1 } })
    expect(issues().map((issue) => issue.code)).toEqual(['large_price_move', 'replaces_earlier_entry'])
    // The slip was replaced, so nothing on file is waiting to be confirmed for a large move any more.
    const current = observations().filter((row) => row.supersededAt === null)
    expect(current.map((row) => row.priceCents)).toEqual([1000, 1050])
  })

  it('turns away a row when two sheets of one run disagree about it, and says which sheet', async () => {
    harness.writeSheet('a.csv', sheetText(week('2026-11-17', { '1001': '10.00', '1002': '8.00' })))
    harness.writeSheet('b.csv', sheetText(week('2026-11-17', { '1001': '12.00', '1002': '8.00', '1003': '5.00' })))
    const first = await run()
    const { extracted } = first

    expect(extracted).toMatchObject({
      status: 'partial',
      errorCode: 'rows_rejected',
      stats: { files: 2, rows_read: 5, rows_imported: 3, rows_unchanged: 1, rows_rejected: 1, rows_to_confirm: 0 },
    })
    expect(observations().filter((row) => row.productId === product('1001').id).map((row) => [row.priceCents, row.supersededAt])).toEqual([[1000, null]])
    expect(issues()).toMatchObject([
      {
        line: 2,
        columnName: 'item_number',
        code: 'conflicting_sheets',
        severity: 'error',
        message: '"a.csv" gives a different price for this item and date in the same run. Make the two sheets agree and save the one you changed',
      },
    ])
    expect(imports().map((row) => [row.fileName, row.rowsRejected])).toEqual([
      ['a.csv', 0],
      ['b.csv', 1],
    ])
    // Nothing settles the disagreement on its own: the sheets are not read again until one is changed.
    const next = await nextRun(first.runId)
    expect(next.acquired).toMatchObject({ stats: { files_new: 0, files_already_imported: 2 } })
    expect(observations().filter((row) => row.productId === product('1001').id).map((row) => [row.priceCents, row.supersededAt])).toEqual([[1000, null]])
  })

  it('reads a sheet again once the store is set right, instead of calling it imported', async () => {
    harness.setStore(harness.lowes, '4321')
    harness.writeSheet('week-1.csv', sheetText(week('2026-11-17', { '1001': '10.00', '1002': '8.00' })))
    const wrong = await run()
    expect(wrong.extracted).toMatchObject({ status: 'partial', errorCode: 'rows_rejected', stats: { rows_imported: 0, rows_rejected: 2 } })
    expect(imports()).toMatchObject([{ storeNumber: '4321', rowsRejected: 2 }])

    // While the setting stays as it is, the sheet has been read for that store and is left alone.
    const still = await nextRun(wrong.runId)
    expect(still.acquired).toMatchObject({ stats: { files_new: 0, files_already_imported: 1 } })

    harness.setStore(harness.lowes, LOWES_STORE)
    const fixed = await nextRun(still.runId)
    expect(fixed.acquired).toMatchObject({ stats: { files_new: 1, files_already_imported: 0 } })
    expect(fixed.extracted).toMatchObject({ status: 'succeeded', stats: { rows_imported: 2, rows_rejected: 0 } })
    expect(lowesProducts()).toHaveLength(2)
    expect(db().select().from(snapshotTable).all()).toHaveLength(1)
    expect(imports().map((row) => [row.storeNumber, row.rowsImported])).toEqual([
      ['4321', 0],
      [LOWES_STORE, 2],
    ])

    const after = await nextRun(fixed.runId)
    expect(after.acquired).toMatchObject({ stats: { files_new: 0, files_already_imported: 1 } })
    expect(observations()).toHaveLength(2)
  })

  it('refuses a change of store once prices are on file: one database holds one store', async () => {
    harness.writeSheet('week-1.csv', sheetText(week('2026-11-17', { '1001': '10.00' })))
    const first = await run()
    harness.setStore(harness.lowes, '4321')
    harness.writeSheet('week-2.csv', sheetText(week('2026-11-24', { '1001': '11.00' }).map((row) => ({ ...row, store_number: '4321' }))))
    const before = everything()
    const moved = await nextRun(first.runId)
    expect(moved.acquired).toMatchObject({ status: 'failed', errorCode: 'other_store' })
    expect(moved.acquired.errorDetail).toBe(
      `This database holds Lowe's prices for store ${LOWES_STORE}. Set LOWES_STORE_NUMBER back to ${LOWES_STORE}, or use a separate database (DATABASE_PATH) for store 4321`,
    )
    expect(everything()).toEqual(before)
    // Set back, the same database goes on as before.
    harness.setStore(harness.lowes, LOWES_STORE)
    const back = await nextRun(moved.runId)
    expect(back.acquired).toMatchObject({ status: 'succeeded', stats: { files_new: 1, files_already_imported: 1 } })
    expect(back.extracted).toMatchObject({ status: 'partial', errorCode: 'rows_rejected', stats: { rows_rejected: 1 } })
  })

  it('never reads one sheet for two stores into the same database', async () => {
    harness.setStore(harness.lowes, '1111')
    harness.writeSheet('both.csv', sheetText([
      { item_number: '1001', store_number: '1111', price: '10.00' },
      { item_number: '1001', store_number: '2222', price: '11.00' },
    ]))
    const first = await run()
    expect(first.extracted).toMatchObject({ status: 'partial', stats: { rows_imported: 1, rows_rejected: 1 } })
    const before = everything()
    harness.setStore(harness.lowes, '2222')
    const moved = await nextRun(first.runId)
    expect(moved.acquired).toMatchObject({ status: 'failed', errorCode: 'other_store' })
    expect(everything()).toEqual(before)
  })

  it('checks the store again when the rows are written, in case it changed after the sheet was picked up', async () => {
    harness.writeSheet('week-1.csv', sheetText(week('2026-11-17', { '1001': '10.00' })))
    const first = await run()
    harness.endRun(first.runId)
    harness.writeSheet('week-2.csv', sheetText(week('2026-11-24', { '1001': '11.00' }).map((row) => ({ ...row, store_number: '4321' }))))
    const acquireJob = harness.startJob('acquire', harness.lowes)
    const deps = harness.importDeps()
    expect(await createImportAcquireStage(deps)(harness.context(acquireJob))).toMatchObject({ status: 'succeeded', stats: { files_new: 1 } })
    harness.setStore(harness.lowes, '4321')
    const before = { products: lowesProducts(), observations: observations(), imports: imports() }
    const extractJob = harness.jobOf(acquireJob.pipelineRunId, 'extract', harness.lowes)
    expect(await createImportExtractStage(deps)(harness.context(extractJob))).toMatchObject({ status: 'failed', errorCode: 'other_store' })
    expect({ products: lowesProducts(), observations: observations(), imports: imports() }).toEqual(before)
  })

  it('leaves out a row dated after today, and reads the sheet again only once it is saved again', async () => {
    const tomorrow = new Date(harness.now() + DAY_MS)
    const date = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`
    harness.writeSheet('early.csv', sheetText([{ observed_date: date, item_number: '1001' }]))
    const early = await run()
    expect(early.extracted).toMatchObject({ status: 'partial', stats: { rows_rejected: 1 } })
    expect(issues()).toMatchObject([{ code: 'future_date' }])
    const later = await nextRun(early.runId)
    expect(later.acquired).toMatchObject({ stats: { files_new: 0, files_already_imported: 1 } })
    harness.writeSheet('early.csv', `${sheetText([{ observed_date: date, item_number: '1001' }])}\n`)
    const saved = await nextRun(later.runId)
    expect(saved.extracted).toMatchObject({ status: 'succeeded', stats: { rows_imported: 1 } })
  })

  it('keeps a correction when the sheets it corrected are still in the folder', async () => {
    harness.writeSheet('week-1.csv', sheetText(week('2026-11-10', { '1001': '10.00' })))
    const first = await run()
    // A second sheet repeats the row and also holds one that is turned away.
    harness.writeSheet('prices.csv', sheetText([...week('2026-11-10', { '1001': '10.00' }), { item_number: '1009', store_number: '9999' }]))
    const second = await nextRun(first.runId)
    // The correcting sheet sorts before both: its place in the folder does not matter.
    harness.writeSheet('0-fix.csv', sheetText(week('2026-11-10', { '1001': '12.00' })))
    const third = await nextRun(second.runId)
    expect(third.extracted).toMatchObject({ status: 'partial', errorCode: 'prices_to_confirm', stats: { files: 1, rows_imported: 1, rows_rejected: 0 } })
    const fourth = await nextRun(third.runId)
    expect(fourth.acquired).toMatchObject({ stats: { files_new: 0, files_already_imported: 3 } })
    expect(fourth.extracted).toMatchObject({ status: 'succeeded', stats: { files: 0 } })
    expect(observations().map((row) => [row.priceCents, row.supersededAt === null])).toEqual([
      [1000, false],
      [1200, true],
    ])
    expect(issues().map((issue) => issue.code)).toEqual(['wrong_store', 'replaces_earlier_entry'])
  })

  it('takes the price a sheet gives when that sheet is saved again, even one corrected elsewhere, and reports it', async () => {
    harness.writeSheet('prices.csv', sheetText(week('2026-11-10', { '1001': '10.00' })))
    const first = await run()
    harness.writeSheet('fix.csv', sheetText(week('2026-11-10', { '1001': '12.00' })))
    const second = await nextRun(first.runId)
    // The first sheet grows by a week and still says $10.00 for the corrected date.
    harness.writeSheet('prices.csv', sheetText([...week('2026-11-10', { '1001': '10.00' }), ...week('2026-11-17', { '1001': '10.50' })]))
    const third = await nextRun(second.runId)
    expect(third.extracted).toMatchObject({ status: 'partial', errorCode: 'prices_to_confirm', stats: { rows_imported: 2, rows_to_confirm: 1 } })
    expect(issues().at(-1)).toMatchObject({ code: 'replaces_earlier_entry', message: 'Replaces what was entered earlier for 2026-11-10 ($12.00)' })
    expect(observations().filter((row) => row.supersededAt === null).map((row) => row.priceCents)).toEqual([1000, 1050])
  })

  it('keeps at most the limit of a sheet\'s row errors, and still counts every row', async () => {
    const settings = { ...harness.importDeps().settings, maxIssuesPerSheet: 3 }
    harness.writeSheet('bad.csv', sheetText(Array.from({ length: 8 }, (_, index) => ({ item_number: `200${index}`, price: 'x' }))))
    const { extracted } = await run({ settings })
    expect(extracted).toMatchObject({ status: 'partial', stats: { rows_read: 8, rows_rejected: 8 } })
    expect(issues().map((issue) => issue.line)).toEqual([2, 3, 4])
  })

  it('tries a sheet it could not open again when the step is retried', async () => {
    harness.writeSheet('week-1.csv', new Uint8Array([0x43, 0x61, 0x66, 0xe9]))
    const job = harness.startJob('acquire', harness.lowes)
    const stage = createImportAcquireStage(harness.importDeps())
    expect(await stage(harness.context(job))).toMatchObject({ status: 'partial', errorCode: 'files_unreadable' })
    expect(await stage(harness.context(job))).toMatchObject({ status: 'partial', stats: { files_unreadable: 1 } })
    harness.writeSheet('week-1.csv', sheetText([{ item_number: '1001' }]))
    expect(await stage(harness.context(job))).toMatchObject({ status: 'succeeded', stats: { files_new: 1, files_unreadable: 0 } })
    expect(tasks(job.pipelineRunId)).toMatchObject([{ status: 'done' }])
  })

  it('keeps a sheet with key= or token= in a cell exactly as it was typed', async () => {
    const rows: SheetCells[] = [{ item_number: '1001', title: 'Duracell token=5', product_url: 'https://www.lowes.com/pd/x/1001?key=abc' }]
    harness.writeSheet('week-1.csv', sheetText(rows))
    const { extracted } = await run()
    expect(extracted).toMatchObject({ status: 'succeeded', stats: { rows_imported: 1 } })
    expect(product('1001')).toMatchObject({ title: 'Duracell token=5', url: 'https://www.lowes.com/pd/x/1001' })
  })

  it('refuses made-up rows in the real folder', async () => {
    const rows: SheetCells[] = [
      { item_number: 'SIM-0001', product_url: 'https://simulated.invalid/lowes/pd/SIM-0001' },
      { item_number: 'SIM-0002', product_url: 'https://simulated.invalid/lowes/pd/SIM-0002', store_number: 'SIM-0000' },
      { item_number: '1001' },
    ]
    harness.writeSheet('mixed.csv', sheetText(rows))
    harness.writeSheet('copied-by-mistake.csv', readFileSync(SIMULATED_SHEET))
    // Four days on, no date in the made-up sheet lies in the future: its rows are refused for what they are.
    harness.advance(4 * DAY_MS)
    const { extracted } = await run()
    // The 2 made-up rows of the first sheet, and all 231 of the copied one.
    expect(extracted).toMatchObject({ status: 'partial', stats: { rows_imported: 1, rows_rejected: 233 } })
    expect(lowesProducts().map((row) => [row.externalId, row.isSimulated])).toEqual([['1001', false]])
    // A made-up row is refused for its store when that is wrong, and for its item number when the store was faked.
    expect(issues().filter((issue) => issue.code === 'simulated_not_allowed')).toMatchObject([{ line: 2, columnName: 'item_number', severity: 'error' }])
    expect(new Set(issues().map((issue) => issue.code))).toEqual(new Set(['simulated_not_allowed', 'wrong_store']))
    expect(observations()).toHaveLength(1)
  })

  it('in simulated mode reads only the made-up sheet, with its own store, and never the real folder', async () => {
    harness.setStore(harness.lowes, null)
    harness.writeSheet('lowes-batteries-simulated.csv', readFileSync(SIMULATED_SHEET), 'simulated')
    harness.writeSheet('other.csv', sheetText([{ item_number: '1001' }]), 'simulated')
    harness.writeSheet('real.csv', sheetText([{ item_number: '1001' }]))
    // The made-up sheet's newest prices are dated three days after the test clock starts; four days on they are in the past everywhere.
    harness.advance(4 * DAY_MS)
    const { acquired, extracted, runId } = await run({ source: 'simulated' })

    expect(acquired).toMatchObject({ status: 'succeeded', stats: { files_found: 1, files_new: 1 } })
    // Three dates of 77 products, with no price move large enough to need confirming.
    expect(extracted).toMatchObject({ status: 'succeeded', stats: { files: 1, rows_read: 231, rows_imported: 231, rows_rejected: 0, rows_to_confirm: 0 } })
    expect(tasks(runId).map((task) => task.url)).toEqual(['import:simulated/lowes-batteries-simulated.csv'])
    expect(lowesProducts()).toHaveLength(77)
    expect(lowesProducts().every((row) => row.isSimulated && row.externalId.startsWith('SIM-') && row.url.startsWith('https://simulated.invalid/'))).toBe(true)
    expect(observations()).toHaveLength(231)
    expect(observations().every((row) => row.storeId === 'SIM-0000' && row.supersededAt === null)).toBe(true)
    expect(observations().filter((row) => row.isPromo)).toHaveLength(17)
    // Made-up sheets are archived apart from real ones.
    expect(db().select().from(snapshotTable).all()[0].path).toMatch(/^lowes-simulated\/\d{4}-\d{2}\/listing-[0-9a-f]{64}\.csv$/)
  }, WHOLE_SHEET_TIMEOUT_MS)

  it('turns away a real-looking row in the simulated sheet, and marks whatever it imports as made up', async () => {
    harness.setStore(harness.lowes, null)
    const rows: SheetCells[] = [
      { store_number: 'SIM-0000', item_number: '5001234' },
      { store_number: 'SIM-0000', item_number: 'SIM-0001', product_url: 'https://simulated.invalid/lowes/pd/SIM-0001' },
    ]
    harness.writeSheet('lowes-batteries-simulated.csv', sheetText(rows), 'simulated')
    const { extracted } = await run({ source: 'simulated' })
    expect(extracted).toMatchObject({ status: 'partial', errorCode: 'rows_rejected', stats: { rows_imported: 1, rows_rejected: 1 } })
    expect(issues()).toMatchObject([{ line: 2, columnName: 'item_number', code: 'real_row_in_simulated_sheet' }])
    expect(lowesProducts().map((row) => [row.externalId, row.isSimulated])).toEqual([['SIM-0001', true]])
  })

  it('checks again, where the rows are written, that real and made-up prices stay apart', async () => {
    // A real sheet is archived but not yet read when made-up prices arrive in the same database.
    harness.writeSheet('real.csv', sheetText([{ item_number: '1001' }]))
    const acquireJob = harness.startJob('acquire', harness.lowes)
    await createImportAcquireStage(harness.importDeps())(harness.context(acquireJob))
    database().prepare("insert into products (retailer_id, external_id, url, title, is_simulated, first_seen_at, last_seen_at, created_at, updated_at) values (?, 'SIM-0001', 'https://simulated.invalid/p', 'Made up', 1, 1, 1, 1, 1)").run(harness.lowes.id)
    const extractJob = harness.jobOf(acquireJob.pipelineRunId, 'extract', harness.lowes)
    expect(await createImportExtractStage(harness.importDeps())(harness.context(extractJob))).toMatchObject({ status: 'failed', errorCode: 'mixed_data' })
    expect(lowesProducts().map((row) => row.externalId)).toEqual(['SIM-0001'])
    expect(imports()).toEqual([])
  })

  it('refuses a retailer whose folder would be the simulated folder', async () => {
    const settings = { ...harness.importDeps().settings, simulated: { ...harness.importDeps().settings.simulated, folder: 'lowes' } }
    const job = harness.startJob('acquire', harness.lowes)
    expect(await createImportAcquireStage(harness.importDeps({ settings }))(harness.context(job))).toMatchObject({ status: 'failed', errorCode: 'bad_job' })
  })

  it('keeps real and made-up prices out of the same database', async () => {
    harness.writeSheet('real.csv', sheetText([{ item_number: '1001' }]))
    const real = await run()
    harness.writeSheet('lowes-batteries-simulated.csv', readFileSync(SIMULATED_SHEET), 'simulated')
    const simulated = await nextRun(real.runId, { source: 'simulated' })
    expect(simulated.acquired).toEqual({
      status: 'failed',
      errorCode: 'mixed_data',
      errorDetail: "This database holds real Lowe's prices. Use a separate database (DATABASE_PATH) for the simulated sheet",
    })
    expect(lowesProducts()).toHaveLength(1)
  })

  it('refuses a real sheet in a database that holds made-up prices', async () => {
    harness.writeSheet('lowes-batteries-simulated.csv', readFileSync(SIMULATED_SHEET), 'simulated')
    harness.advance(4 * DAY_MS)
    const simulated = await run({ source: 'simulated' })
    expect(simulated.extracted).toMatchObject({ status: 'succeeded', stats: { rows_imported: 231 } })
    harness.writeSheet('real.csv', sheetText([{ item_number: '1001' }]))
    const real = await nextRun(simulated.runId)
    expect(real.acquired).toMatchObject({ status: 'failed', errorCode: 'mixed_data' })
    expect(lowesProducts().every((row) => row.isSimulated)).toBe(true)
  })

  it('stops with a plain instruction when a sheet is waiting and no store is set', async () => {
    harness.setStore(harness.lowes, null)
    const empty = await run()
    expect(empty.acquired.status).toBe('succeeded')
    harness.writeSheet('prices.csv', sheetText([{ item_number: '1001' }]))
    expect((await nextRun(empty.runId)).acquired).toEqual({
      status: 'failed',
      errorCode: 'no_store',
      errorDetail: 'Lowe\'s has no store set. Put LOWES_STORE_NUMBER in .env.local and run "npm run setup"',
    })
    expect(db().select().from(snapshotTable).all()).toEqual([])
  })

  it('records a sheet it cannot read as a sheet at all, with the reason, and does not ask again until it changes', async () => {
    harness.writeSheet('wrong.csv', 'date,item,price\n2026-11-17,1001,16.98\n')
    const first = await run()
    expect(first.extracted).toMatchObject({ status: 'partial', errorCode: 'sheet_refused', stats: { files: 1, files_refused: 1, rows_imported: 0 } })
    expect(imports()).toMatchObject([{ fileName: 'wrong.csv', refusalCode: 'wrong_columns', rowsRead: 0 }])
    expect(imports()[0].refusalDetail).toContain('Missing: observed_date')
    const second = await nextRun(first.runId)
    expect(second.acquired).toMatchObject({ stats: { files_already_imported: 1, files_new: 0 } })
    expect(second.extracted.status).toBe('succeeded')
  })

  it('reports a file that is not saved as UTF-8 and still imports the others', async () => {
    harness.writeSheet('a-excel.csv', new Uint8Array([0x43, 0x61, 0x66, 0xe9]))
    harness.writeSheet('b-good.csv', sheetText([{ item_number: '1001' }]))
    const { acquired, extracted, runId } = await run()
    expect(acquired).toEqual({
      status: 'partial',
      errorCode: 'files_unreadable',
      errorDetail: 'a-excel.csv is not saved as UTF-8. In Excel, choose "CSV UTF-8 (Comma delimited)" when saving',
      stats: { files_found: 2, files_new: 1, files_already_imported: 0, files_unreadable: 1 },
    })
    expect(tasks(runId).map((task) => [task.status, task.outcomeCode])).toEqual([
      ['failed', 'not_utf8'],
      ['done', null],
    ])
    expect(extracted).toMatchObject({ status: 'succeeded', stats: { rows_imported: 1 } })
  })

  it('refuses a folder with too many sheets waiting, importing none', async () => {
    const settings = { ...harness.importDeps().settings, maxFiles: 2 }
    ;['a', 'b', 'c'].forEach((name) => harness.writeSheet(`${name}.csv`, sheetText([{ item_number: '1001', price: `1${name.charCodeAt(0) % 10}.00` }])))
    const { acquired } = await run({ settings })
    expect(acquired).toEqual({ status: 'failed', errorCode: 'too_many_files', errorDetail: '3 sheets are waiting; the most allowed at once is 2' })
    expect(db().select().from(snapshotTable).all()).toEqual([])
  })

  it('imports a sheet that an earlier run archived but never read', async () => {
    harness.writeSheet('prices.csv', sheetText([{ item_number: '1001' }]))
    const interrupted = harness.startJob('acquire', harness.lowes)
    await createImportAcquireStage(harness.importDeps())(harness.context(interrupted))
    expect(imports()).toEqual([])
    const next = await nextRun(interrupted.pipelineRunId)
    expect(next.acquired).toMatchObject({ stats: { files_new: 1 } })
    expect(next.extracted).toMatchObject({ status: 'succeeded', stats: { rows_imported: 1 } })
    expect(db().select().from(snapshotTable).all()).toHaveLength(1)
  })

  it('reads each sheet once, even when the step is run again', async () => {
    harness.writeSheet('prices.csv', sheetText(week('2026-11-17', { '1001': '16.98' })))
    const { extractJob } = await run()
    const before = everything()
    const again = await createImportExtractStage(harness.importDeps())(harness.context(extractJob))
    expect(again).toMatchObject({ status: 'succeeded', stats: { files: 1, rows_imported: 1 } })
    expect(everything()).toEqual(before)
  })

  it('stops as snapshot_corrupt when an archived sheet was changed on disk, writing nothing', async () => {
    harness.writeSheet('prices.csv', sheetText([{ item_number: '1001' }]))
    const acquireJob = harness.startJob('acquire', harness.lowes)
    await createImportAcquireStage(harness.importDeps())(harness.context(acquireJob))
    const [snapshot] = db().select().from(snapshotTable).all()
    writeFileSync(path.join(harness.rawDirectory, snapshot.path), 'tampered')
    const extractJob = harness.jobOf(acquireJob.pipelineRunId, 'extract', harness.lowes)
    const result = await createImportExtractStage(harness.importDeps())(harness.context(extractJob))
    expect(result).toMatchObject({ status: 'failed', errorCode: 'snapshot_corrupt' })
    expect(lowesProducts()).toEqual([])
  })

  it('writes nothing once the job is no longer ours', async () => {
    harness.writeSheet('prices.csv', sheetText([{ item_number: '1001' }]))
    const controller = new AbortController()
    controller.abort()
    const checkpoint = () => {
      throw new StageInterrupt('lost')
    }
    const job = harness.startJob('acquire', harness.lowes)
    await expect(createImportAcquireStage(harness.importDeps())(harness.context(job, { checkpoint, signal: controller.signal }))).rejects.toBeInstanceOf(
      StageInterrupt,
    )
    expect(db().select().from(snapshotTable).all()).toEqual([])
    expect(tasks(job.pipelineRunId)).toEqual([])
  })
})
