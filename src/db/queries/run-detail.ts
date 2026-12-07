import { asc, eq } from 'drizzle-orm'
import type { JobStage } from '@/core/runs/plan'
import type { JobStatus, RunStatus } from '@/core/runs/stepper'
import type { Executor } from '../connection'
import { jobStatsSchema, parseJsonColumn } from '../json-columns'
import { createCategoryRepository } from '../repositories/categories'
import { createPipelineRunRepository, type PipelineRun } from '../repositories/pipeline-runs'
import { createRetailerRepository } from '../repositories/retailers'
import { createSheetImportRepository, type SheetImport, type SheetImportIssue, type SheetIssueState } from '../repositories/sheet-imports'
import { jobs } from '../schema'

/** What one run's page shows: each job with what it counted, and each price sheet with what was wrong in it. */

export type RunJob = Readonly<{
  id: number
  stage: JobStage
  /** Null for a job that works across retailers. */
  retailerName: string | null
  status: JobStatus
  stats: Readonly<Record<string, number>>
  errorCode: string | null
  errorDetail: string | null
  startedAt: number | null
  finishedAt: number | null
}>

export type SheetIssueView = Readonly<{
  id: number
  line: number
  columnName: string | null
  code: string
  severity: SheetImportIssue['severity']
  message: string
  /** True for a warning nobody has confirmed yet, about a price that is still the one on file. */
  needsConfirmation: boolean
}>

export type SheetReport = Readonly<{
  id: number
  fileName: string
  retailerName: string
  importedAt: number
  rowsRead: number
  rowsImported: number
  rowsUnchanged: number
  rowsRejected: number
  /** Rows imported that need a person to confirm them. */
  rowsFlagged: number
  /** The store the sheet was read for. */
  storeNumber: string
  /** Set when the whole file was refused. */
  refusalCode: string | null
  refusalDetail: string | null
  /** Every problem found; `issues` holds at most the page limit of them, in file order. */
  issueCount: number
  issues: readonly SheetIssueView[]
}>

/** Whether a job of the run is in hand, and a mark that differs whenever a job was added or changed status. */
export type RunActivity = Readonly<{ isBusy: boolean; mark: string }>

export type RunDetail = Readonly<{
  run: Readonly<{
    id: number
    categoryName: string
    status: RunStatus
    trigger: PipelineRun['trigger']
    startedAt: number
    finishedAt: number | null
  }>
  jobs: readonly RunJob[]
  sheets: readonly SheetReport[]
  activity: RunActivity
}>

const statsOf = (text: string | null): Readonly<Record<string, number>> => {
  if (text === null) return {}
  const parsed = parseJsonColumn(jobStatsSchema, text, 'jobs.stats')
  return Object.fromEntries(Object.entries(parsed).filter(([key]) => key !== 'schema_version'))
}

const toIssue = (issue: SheetIssueState): SheetIssueView => ({
  id: issue.id,
  line: issue.line,
  columnName: issue.columnName,
  code: issue.code,
  severity: issue.severity,
  message: issue.message,
  needsConfirmation: issue.severity === 'warning' && issue.confirmedAt === null && issue.isObservationCurrent,
})

const BUSY: readonly JobStatus[] = ['queued', 'running']

/**
 * A run that has not ended is not thereby busy: one waiting for a decision
 * has no job in hand. And an ended run can be busy: a job can be added to it.
 */
const activityOf = (rows: readonly Readonly<{ id: number; status: JobStatus }>[]): RunActivity => ({
  isBusy: rows.some((job) => BUSY.includes(job.status)),
  mark: rows.map((job) => `${job.id}:${job.status}`).join(','),
})

/** What a run's open page asks for to learn whether it is out of date. Null when the run does not exist. */
export function loadRunActivity(executor: Executor, runId: number): RunActivity | null {
  if (createPipelineRunRepository(executor).findById(runId) === null) return null
  const rows = executor.select({ id: jobs.id, status: jobs.status }).from(jobs).where(eq(jobs.pipelineRunId, runId)).orderBy(asc(jobs.id)).all()
  return activityOf(rows)
}

export function loadRunDetail(executor: Executor, runId: number, issueLimit: number): RunDetail | null {
  const run = createPipelineRunRepository(executor).findById(runId)
  if (run === null) return null
  const retailerNames = new Map(createRetailerRepository(executor).findAll().map((retailer) => [retailer.id, retailer.name]))
  const category = createCategoryRepository(executor).findById(run.categoryId)
  const imports = createSheetImportRepository(executor)
  const toSheet = (sheet: SheetImport): SheetReport => ({
    id: sheet.id,
    fileName: sheet.fileName,
    retailerName: retailerNames.get(sheet.retailerId) ?? 'Unknown retailer',
    importedAt: sheet.importedAt,
    rowsRead: sheet.rowsRead,
    rowsImported: sheet.rowsImported,
    rowsUnchanged: sheet.rowsUnchanged,
    rowsRejected: sheet.rowsRejected,
    rowsFlagged: sheet.rowsFlagged,
    storeNumber: sheet.storeNumber,
    refusalCode: sheet.refusalCode,
    refusalDetail: sheet.refusalDetail,
    issueCount: imports.countIssues(sheet.id),
    issues: imports.findIssues(sheet.id, issueLimit).map(toIssue),
  })
  const jobRows = executor.select().from(jobs).where(eq(jobs.pipelineRunId, runId)).orderBy(asc(jobs.id)).all()
  return {
    run: {
      id: run.id,
      categoryName: category?.name ?? 'Unknown category',
      status: run.status,
      trigger: run.trigger,
      startedAt: run.startedAt,
      finishedAt: run.finishedAt,
    },
    jobs: jobRows.map((job) => ({
      id: job.id,
      stage: job.stage,
      retailerName: job.retailerId === null ? null : (retailerNames.get(job.retailerId) ?? null),
      status: job.status,
      stats: statsOf(job.stats),
      errorCode: job.errorCode,
      errorDetail: job.errorDetail,
      startedAt: job.startedAt,
      finishedAt: job.finishedAt,
    })),
    sheets: imports.findByRun(runId).map(toSheet),
    activity: activityOf(jobRows),
  }
}
