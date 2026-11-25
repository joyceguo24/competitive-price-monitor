import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadProductDetail, loadProductList } from '@/db/queries/product-list'
import { loadRunActivity, loadRunDetail } from '@/db/queries/run-detail'
import { createProductRepository } from '@/db/repositories/products'
import { createJobRepository, type Job } from '@/db/repositories/jobs'
import { createImportAcquireStage } from '@/pipeline/stages/import-acquire'
import { createImportExtractStage } from '@/pipeline/stages/import-extract'
import type { StageResult } from '@/pipeline/stage'
import { createStageHarness, LOWES_STORE, type SheetCells, sheetText, type StageHarness } from './stage-helpers'

const DAY_MS = 24 * 60 * 60 * 1000

describe('run details', () => {
  let harness: StageHarness
  const db = () => harness.database.db

  /** Records a job's result the way the worker's queue does, without the queue. */
  const settle = (job: Job, result: StageResult) =>
    harness.database.sqlite
      .prepare('update jobs set status = ?, stats = ?, error_code = ?, error_detail = ?, started_at = ?, finished_at = ? where id = ?')
      .run(
        result.status,
        JSON.stringify({ schema_version: 1, ...result.stats }),
        result.errorCode ?? null,
        result.errorDetail ?? null,
        harness.now(),
        harness.now() + 3_000,
        job.id,
      )

  /** Runs the two import jobs of a new run and records their results as the worker would. */
  const importRun = async () => {
    const acquireJob = harness.startJob('acquire', harness.lowes)
    const deps = harness.importDeps()
    const acquired = await createImportAcquireStage(deps)(harness.context(acquireJob))
    settle(acquireJob, acquired)
    const extractJob = harness.jobOf(acquireJob.pipelineRunId, 'extract', harness.lowes)
    const extracted = await createImportExtractStage(deps)(harness.context(extractJob))
    settle(extractJob, extracted)
    return acquireJob.pipelineRunId
  }

  beforeEach(() => {
    harness = createStageHarness()
    harness.setStore(harness.lowes, LOWES_STORE)
  })

  afterEach(() => harness.destroy())

  it('shows each job with what it counted, and each sheet with its problems by line', async () => {
    const rows: SheetCells[] = [{ item_number: '1001' }, { item_number: '1002', price: 'abc' }, { item_number: '1003', upc: '123' }]
    harness.writeSheet('week-1.csv', sheetText(rows))
    harness.writeSheet('wrong.csv', 'a,b\n1,2\n')
    const runId = await importRun()

    createJobRepository(db()).enqueue({ pipelineRunId: runId, stage: 'match', retailerId: null, planIndex: 6 }, harness.now())

    const detail = loadRunDetail(db(), runId, 50)
    expect(detail?.run).toMatchObject({ id: runId, categoryName: 'Batteries', status: 'running', trigger: 'manual' })
    expect(detail?.jobs.slice(0, 2)).toMatchObject([
      { stage: 'acquire', retailerName: "Lowe's", status: 'succeeded', stats: { files_found: 2, files_new: 2 }, errorCode: null },
      { stage: 'extract', retailerName: "Lowe's", status: 'partial', stats: { rows_imported: 1, rows_rejected: 2, files_refused: 1 }, errorCode: 'sheet_refused' },
    ])
    expect(detail?.jobs.at(-1)).toMatchObject({ stage: 'match', retailerName: null, status: 'queued', stats: {}, startedAt: null })
    expect(detail?.jobs[1].stats).not.toHaveProperty('schema_version')
    expect(detail?.sheets).toMatchObject([
      {
        fileName: 'week-1.csv',
        retailerName: "Lowe's",
        rowsRead: 3,
        rowsImported: 1,
        rowsRejected: 2,
        refusalCode: null,
        issueCount: 2,
        issues: [
          { line: 3, columnName: 'price', code: 'bad_price', severity: 'error', needsConfirmation: false },
          { line: 4, columnName: 'upc', code: 'bad_upc', severity: 'error', needsConfirmation: false },
        ],
      },
      { fileName: 'wrong.csv', refusalCode: 'wrong_columns', rowsRead: 0, issueCount: 0, issues: [] },
    ])
  })

  it('shows at most the limit of a sheet\'s problems and still says how many there are', async () => {
    harness.writeSheet('week-1.csv', sheetText(Array.from({ length: 6 }, (_, index) => ({ item_number: `100${index}`, price: 'x' }))))
    const detail = loadRunDetail(db(), await importRun(), 4)
    expect(detail?.sheets[0]).toMatchObject({ issueCount: 6, rowsRejected: 6 })
    expect(detail?.sheets[0].issues.map((issue) => issue.line)).toEqual([2, 3, 4, 5])
  })

  it('says whether a job of the run is in hand, with a mark that changes whenever a job is added or changes', async () => {
    const runId = await importRun()
    // The run has not ended, but no job is waiting or working: nothing is in hand.
    const idle = loadRunActivity(db(), runId)
    expect(idle).toMatchObject({ isBusy: false })
    expect(loadRunDetail(db(), runId, 50)?.activity).toEqual(idle)

    const added = createJobRepository(db()).enqueue({ pipelineRunId: runId, stage: 'normalize', retailerId: harness.lowes.id, planIndex: 2 }, harness.now())
    const waiting = loadRunActivity(db(), runId)
    expect(waiting?.isBusy).toBe(true)
    expect(waiting?.mark).not.toBe(idle?.mark)

    settle(added, { status: 'succeeded' })
    const done = loadRunActivity(db(), runId)
    expect(done?.isBusy).toBe(false)
    expect(new Set([idle?.mark, waiting?.mark, done?.mark]).size).toBe(3)
    expect(loadRunActivity(db(), 999)).toBeNull()
  })

  it('has nothing for a run that does not exist, and no sheets for a run that read none', async () => {
    expect(loadRunDetail(db(), 999, 50)).toBeNull()
    const detail = loadRunDetail(db(), await importRun(), 50)
    expect(detail?.sheets).toEqual([])
    expect(detail?.jobs.map((job) => [job.stage, job.status])).toEqual([
      ['acquire', 'succeeded'],
      ['extract', 'succeeded'],
    ])
  })

  it('marks a price that moved a long way as needing confirmation, on the run and on the product', async () => {
    harness.writeSheet('week-1.csv', sheetText([{ observed_date: '2026-11-10', item_number: '1001', price: '16.98' }]))
    const first = await importRun()
    harness.endRun(first)
    harness.advance(7 * DAY_MS)
    harness.writeSheet('week-2.csv', sheetText([{ observed_date: '2026-11-17', item_number: '1001', price: '1.69' }]))
    const second = await importRun()

    expect(loadRunDetail(db(), second, 50)?.sheets[0].issues).toMatchObject([
      { line: 2, code: 'large_price_move', severity: 'warning', needsConfirmation: true },
    ])
    expect(loadRunDetail(db(), second, 50)?.sheets[0]).toMatchObject({ rowsFlagged: 1, storeNumber: LOWES_STORE })
    expect(loadRunDetail(db(), second, 50)?.jobs[1]).toMatchObject({ status: 'partial', errorCode: 'prices_to_confirm', stats: { rows_to_confirm: 1 } })
    const product = createProductRepository(db()).findByExternalId(harness.lowes.id, '1001')
    const detail = loadProductDetail(db(), product?.id ?? 0, 10)
    expect(detail).toMatchObject({ retailerName: "Lowe's", isHandEntered: true, isSimulated: false, url: 'https://www.lowes.com/pd/battery/1001' })
    expect(detail?.history.map((row) => [row.priceCents, row.needsConfirmation])).toEqual([
      [169, true],
      [1698, false],
    ])
    expect(loadProductList(db(), { retailerId: harness.lowes.id }, 10)).toMatchObject({ matching: 1, rows: [{ externalId: '1001', latest: { priceCents: 169 } }] })

    // Once the slip is corrected, the old flag no longer asks for anything.
    harness.endRun(second)
    harness.advance(DAY_MS)
    harness.writeSheet('week-2.csv', sheetText([{ observed_date: '2026-11-17', item_number: '1001', price: '16.48' }]))
    const third = await importRun()
    expect(loadRunDetail(db(), second, 50)?.sheets[0].issues).toMatchObject([{ code: 'large_price_move', needsConfirmation: false }])
    expect(loadRunDetail(db(), third, 50)?.sheets[0].issues).toMatchObject([{ code: 'replaces_earlier_entry', needsConfirmation: true }])
    expect(loadProductDetail(db(), product?.id ?? 0, 10)?.history.map((row) => [row.priceCents, row.needsConfirmation])).toEqual([
      [1648, true],
      [1698, false],
    ])
  })

  it('says which store a sheet was read for', async () => {
    harness.writeSheet('week-1.csv', sheetText([{ item_number: '1001', store_number: '9999' }]))
    expect(loadRunDetail(db(), await importRun(), 50)?.sheets[0]).toMatchObject({ storeNumber: LOWES_STORE, rowsRejected: 1, rowsFlagged: 0 })
  })
})
