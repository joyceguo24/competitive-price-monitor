import { type ImportFile, ImportFileError, listImportFiles, readImportFile } from '@/acquire/import-folder'
import { contentHashOf } from '@/acquire/snapshot-store'
import { importRequest } from '@/core/sources/import-request'
import { writeTransaction } from '@/db/connection'
import { createFetchTaskRepository, type FetchTask } from '@/db/repositories/fetch-tasks'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { createRetailerRepository, type Retailer } from '@/db/repositories/retailers'
import { createSheetImportRepository } from '@/db/repositories/sheet-imports'
import type { StageContext, StageHandler, StageResult } from '../stage'
import { type ImportDeps, limitsOf, locationOf, mixedDataRefusal, otherStoreRefusal, type SheetLocation } from './import-settings'

/**
 * Picks up hand-entered price sheets (design doc 5.1). Each sheet is one
 * task. A sheet whose content was imported before is skipped, whatever it is
 * called now; a new one is archived exactly as it was saved, so it can be
 * read again without the file. Files in the folder are never moved, changed
 * or deleted.
 */

type Work = Readonly<{ deps: ImportDeps; context: StageContext; retailer: Retailer; runId: number; location: SheetLocation }>

type FileOutcome =
  | Readonly<{ kind: 'new' | 'already_imported' | 'settled' }>
  | Readonly<{ kind: 'unreadable'; message: string }>
  /** The job must end now with this result. */
  | Readonly<{ kind: 'stop'; result: StageResult }>

const MAX_DETAIL_LENGTH = 1_500
const failed = (errorCode: string, errorDetail: string): StageResult => ({ status: 'failed', errorCode, errorDetail })

/** The store sheets are read for. The made-up sheet has a store of its own. */
const storeOf = (work: Work): string | null => (work.deps.source === 'simulated' ? work.deps.settings.simulated.storeNumber : work.retailer.storeId)

/** Why a new sheet may not be imported into this database right now, if there is a reason. */
function refusalFor(work: Work): StageResult | null {
  const { deps, retailer } = work
  const mixed = mixedDataRefusal(deps.db, retailer, deps.source === 'simulated')
  if (mixed !== null) return mixed
  const storeNumber = storeOf(work)
  if (storeNumber === null) {
    return failed('no_store', `${retailer.name} has no store set. Put LOWES_STORE_NUMBER in .env.local and run "npm run setup"`)
  }
  return otherStoreRefusal(deps.db, retailer, storeNumber)
}

const readOrError = (work: Work, file: ImportFile): string | ImportFileError => {
  try {
    return readImportFile(work.location.root, work.location.folder, file.name, limitsOf(work.deps.settings))
  } catch (error) {
    if (error instanceof ImportFileError) return error
    throw error
  }
}

function archive(work: Work, task: FetchTask, text: string): void {
  const { deps, context, retailer } = work
  // Once aborted the job is no longer ours: write nothing.
  if (context.signal.aborted) context.checkpoint()
  const capturedAt = deps.now()
  // Made-up sheets get an archive folder of their own, so they are never filed among real ones.
  const archiveFolder = deps.source === 'simulated' ? `${retailer.slug}${deps.settings.simulated.archiveSuffix}` : retailer.slug
  writeTransaction(deps.db, (tx) => {
    const snapshot = deps.snapshots.save(tx, {
      retailerId: retailer.id,
      retailerSlug: archiveFolder,
      kind: 'listing',
      url: task.url,
      body: text,
      storeIdSeen: null,
      capturedAt,
      captureMode: 'import',
      extension: 'csv',
    })
    // No call was made, so no HTTP status: an import never counts against a call budget.
    createFetchTaskRepository(tx).markDone(task.id, { jobId: context.job.id, snapshotId: snapshot.id, httpStatus: null, fetchedAt: capturedAt })
  })
}

function takeIn(work: Work, file: ImportFile): FileOutcome {
  const { deps, context, retailer, runId, location } = work
  const tasks = createFetchTaskRepository(deps.db)
  const url = importRequest(location.folder, file.name)
  const task = tasks.ensure({ pipelineRunId: runId, retailerId: retailer.id, url, kind: 'listing' })
  // An earlier attempt of this run already dealt with the file. One it could not open is tried again: it may have been saved since.
  if (task.status !== 'pending' && task.status !== 'failed') return { kind: 'settled' }
  const text = readOrError(work, file)
  if (text instanceof ImportFileError) {
    tasks.markNotDone(task.id, { jobId: context.job.id, status: 'failed', outcomeCode: text.code, httpStatus: null })
    return { kind: 'unreadable', message: text.message }
  }
  // A sheet is imported once per store: only a change of the store setting has it read again.
  const storeNumber = storeOf(work)
  const imports = createSheetImportRepository(deps.db)
  if (storeNumber !== null && imports.isContentImported(retailer.id, contentHashOf(text, 'import'), storeNumber)) {
    tasks.markSkipped(task.id, { jobId: context.job.id, outcomeCode: 'already_imported' })
    return { kind: 'already_imported' }
  }
  const refusal = refusalFor(work)
  if (refusal !== null) return { kind: 'stop', result: refusal }
  archive(work, task, text)
  return { kind: 'new' }
}

const listOrError = (work: Work): readonly ImportFile[] | ImportFileError => {
  try {
    const files = listImportFiles(work.location.root, work.location.folder, limitsOf(work.deps.settings))
    return work.location.onlyFile === null ? files : files.filter((file) => file.name === work.location.onlyFile)
  } catch (error) {
    if (error instanceof ImportFileError) return error
    throw error
  }
}

function collect(work: Work): StageResult {
  const files = listOrError(work)
  if (files instanceof ImportFileError) return failed(files.code, files.message)
  const outcomes: FileOutcome[] = []
  for (const file of files) {
    work.context.checkpoint()
    const outcome = takeIn(work, file)
    if (outcome.kind === 'stop') return outcome.result
    outcomes.push(outcome)
    work.context.reportProgress(outcomes.length, files.length)
  }
  const countOf = (kind: FileOutcome['kind']): number => outcomes.filter((outcome) => outcome.kind === kind).length
  const unreadable = outcomes.flatMap((outcome) => (outcome.kind === 'unreadable' ? [outcome.message] : []))
  const stats = {
    files_found: files.length,
    files_new: countOf('new'),
    files_already_imported: countOf('already_imported'),
    files_unreadable: unreadable.length,
  }
  work.deps.log.info('import_collected', { retailer: work.retailer.slug, source: work.deps.source, ...stats })
  if (unreadable.length === 0) return { status: 'succeeded', stats }
  return { status: 'partial', stats, errorCode: 'files_unreadable', errorDetail: unreadable.join('. ').slice(0, MAX_DETAIL_LENGTH) }
}

export function createImportAcquireStage(deps: ImportDeps): StageHandler {
  return async (context) => {
    const { job } = context
    const retailer = job.retailerId === null ? null : createRetailerRepository(deps.db).findById(job.retailerId)
    const run = createPipelineRunRepository(deps.db).findById(job.pipelineRunId)
    if (retailer === null || run === null) return failed('bad_job', 'The job names no retailer or run')
    // A retailer whose own folder had the simulated folder's name would be read with the rules for made-up rows.
    if (retailer.slug === deps.settings.simulated.folder) return failed('bad_job', 'A retailer cannot be named like the simulated folder')
    return collect({ deps, context, retailer, runId: run.id, location: locationOf(deps, retailer) })
  }
}
