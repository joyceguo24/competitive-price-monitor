import { SnapshotIntegrityError } from '@/acquire/snapshot-store'
import { parseImportRequest } from '@/core/sources/import-request'
import { writeTransaction } from '@/db/connection'
import { createFetchTaskRepository, type FetchTask } from '@/db/repositories/fetch-tasks'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { createRetailerRepository, type Retailer } from '@/db/repositories/retailers'
import { createSheetImportRepository, type SheetImport } from '@/db/repositories/sheet-imports'
import { createSnapshotRepository, type Snapshot } from '@/db/repositories/snapshots'
import { extractPriceSheet, LOWES_SHEET_EXTRACTOR_VERSION } from '@/extract/lowes/price-sheet'
import type { StageContext, StageHandler, StageResult } from '../stage'
import { type ImportDeps, isSimulatedFolder, localIsoDate, mixedDataRefusal, otherStoreRefusal } from './import-settings'
import { writeSheet } from './import-write'

/**
 * Reads the price sheets a run archived (design doc 5.1 and 13). Rows are
 * checked one by one: a bad row is reported with its line and column and
 * left out, never repaired. A sheet is written in one transaction together
 * with the record that it was imported, so reading it again changes nothing.
 */

type Work = Readonly<{ deps: ImportDeps; context: StageContext; retailer: Retailer; runId: number; categoryId: number }>

type Tally = Readonly<{ files: number; refused: number; read: number; imported: number; unchanged: number; rejected: number; flagged: number }>

const NOTHING: Tally = Object.freeze({ files: 0, refused: 0, read: 0, imported: 0, unchanged: 0, rejected: 0, flagged: 0 })
const failed = (errorCode: string, errorDetail: string): StageResult => ({ status: 'failed', errorCode, errorDetail })

const tallyOf = (record: SheetImport): Tally => ({
  files: 1,
  refused: record.refusalCode === null ? 0 : 1,
  read: record.rowsRead,
  imported: record.rowsImported,
  unchanged: record.rowsUnchanged,
  rejected: record.rowsRejected,
  flagged: record.rowsFlagged,
})

const add = (left: Tally, right: Tally): Tally => ({
  files: left.files + right.files,
  refused: left.refused + right.refused,
  read: left.read + right.read,
  imported: left.imported + right.imported,
  unchanged: left.unchanged + right.unchanged,
  rejected: left.rejected + right.rejected,
  flagged: left.flagged + right.flagged,
})

type Sheet = Readonly<{ snapshot: Snapshot; fileName: string; isSimulated: boolean; storeNumber: string }>

/**
 * Whose rules an archived sheet is read by. Made-up rows are allowed only for
 * a file that came from the simulated folder, and that file has its own
 * store; this comes from the archived request text, never from the settings
 * of the moment. Null when a real sheet has no store to be read for.
 */
function describeSheet(work: Work, task: FetchTask, snapshot: Snapshot): Sheet | null {
  const { settings } = work.deps
  const { folder, name } = parseImportRequest(task.url)
  const isSimulated = isSimulatedFolder(settings, folder)
  const storeNumber = isSimulated ? settings.simulated.storeNumber : work.retailer.storeId
  return storeNumber === null ? null : { snapshot, fileName: name, isSimulated, storeNumber }
}

/** Reads one archived sheet and writes it. Returns a result only when the job must end. */
function importSheet(work: Work, sheet: Sheet): SheetImport | StageResult {
  const { deps, context, retailer } = work
  const { settings } = deps
  const reading = extractPriceSheet(deps.snapshots.read(sheet.snapshot), {
    storeNumber: sheet.storeNumber,
    allowSimulated: sheet.isSimulated,
    today: localIsoDate(deps.now()),
    minPriceCents: settings.minPriceCents,
    maxPriceCents: settings.maxPriceCents,
    maxRows: settings.maxRows,
  })
  const target = {
    scope: { retailerId: retailer.id, categoryId: work.categoryId },
    snapshotId: sheet.snapshot.id,
    jobId: context.job.id,
    pipelineRunId: work.runId,
    fileName: sheet.fileName,
    storeNumber: sheet.storeNumber,
    isSimulated: sheet.isSimulated,
    maxIssues: settings.maxIssuesPerSheet,
    zipCode: retailer.storeZip,
    largeMoveBps: settings.largeMoveBps,
    now: deps.now(),
  }
  // Once aborted the job is no longer ours: write nothing.
  if (context.signal.aborted) context.checkpoint()
  // The rules that keep real and made-up prices apart, and one store to a database, are checked again here, where the rows are written.
  return writeTransaction(
    deps.db,
    (tx) => mixedDataRefusal(tx, retailer, sheet.isSimulated) ?? otherStoreRefusal(tx, retailer, sheet.storeNumber) ?? writeSheet(tx, target, reading),
  )
}

function conclude(work: Work, tally: Tally): StageResult {
  const stats = {
    files: tally.files,
    files_refused: tally.refused,
    rows_read: tally.read,
    rows_imported: tally.imported,
    rows_unchanged: tally.unchanged,
    rows_rejected: tally.rejected,
    rows_to_confirm: tally.flagged,
  }
  work.deps.log.info('import_extracted', { retailer: work.retailer.slug, ...stats })
  if (tally.refused > 0) {
    return { status: 'partial', stats, errorCode: 'sheet_refused', errorDetail: `${tally.refused} sheet(s) could not be read. See the run's page for the reason` }
  }
  if (tally.rejected > 0) {
    return { status: 'partial', stats, errorCode: 'rows_rejected', errorDetail: `${tally.rejected} row(s) were left out. See the run's page for each one` }
  }
  if (tally.flagged > 0) {
    const errorDetail = `${tally.flagged} price(s) were imported and need checking. See the run's page for each one`
    return { status: 'partial', stats, errorCode: 'prices_to_confirm', errorDetail }
  }
  return { status: 'succeeded', stats }
}

function extract(work: Work): StageResult {
  const { deps, context, retailer, runId } = work
  const imports = createSheetImportRepository(deps.db)
  const snapshots = createSnapshotRepository(deps.db)
  const tasks = createFetchTaskRepository(deps.db)
    .findByRun(runId, retailer.id)
    .filter((task) => task.status === 'done' && task.snapshotId !== null)
  let tally = NOTHING
  for (const [index, task] of tasks.entries()) {
    context.checkpoint()
    const snapshot = task.snapshotId === null ? null : snapshots.findById(task.snapshotId)
    if (snapshot === null) return failed('snapshot_missing', 'An archived sheet is missing from the index')
    const sheet = describeSheet(work, task, snapshot)
    if (sheet === null) return failed('no_store', `${retailer.name} has no store set. Put LOWES_STORE_NUMBER in .env.local and run "npm run setup"`)
    // Already read for this store, by this job before an interruption: nothing to do.
    const record = imports.findReading(snapshot.id, LOWES_SHEET_EXTRACTOR_VERSION, sheet.storeNumber) ?? importSheet(work, sheet)
    if ('status' in record) return record
    // Only what this run wrote is counted as this run's work.
    if (record.pipelineRunId === runId) tally = add(tally, tallyOf(record))
    context.reportProgress(index + 1, tasks.length)
  }
  return conclude(work, tally)
}

export function createImportExtractStage(deps: ImportDeps): StageHandler {
  return async (context) => {
    const { job } = context
    const retailer = job.retailerId === null ? null : createRetailerRepository(deps.db).findById(job.retailerId)
    const run = createPipelineRunRepository(deps.db).findById(job.pipelineRunId)
    if (retailer === null || run === null) return failed('bad_job', 'The job names no retailer or run')
    try {
      return extract({ deps, context, retailer, runId: run.id, categoryId: run.categoryId })
    } catch (error) {
      if (error instanceof SnapshotIntegrityError) return failed('snapshot_corrupt', error.message)
      throw error
    }
  }
}
