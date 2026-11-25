import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { z } from 'zod'
import { PageHeader } from '@/components/page-header'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadRunDetail } from '@/db/queries/run-detail'
import { formatDateTime, formatDuration } from '@/lib/format'
import { readDatabase } from '../../_lib/web-data'
import { RUN_STATUS_LABELS } from '../../_pipeline/run-history'
import { RunAutoRefresh } from './run-auto-refresh'
import { RunJobs } from './run-jobs'
import { SheetReports } from './sheet-reports'

export const metadata: Metadata = { title: 'Run details' }

type RunParams = Readonly<{ params: Promise<{ runId: string }> }>

/** A run number from the address bar: digits only, never trusted as given. */
const runIdSchema = z
  .string()
  .regex(/^[1-9]\d{0,8}$/)
  .transform(Number)

function NotFound() {
  return (
    <p role="alert" className="text-sm">
      There is no run with that number.{' '}
      <Link href="/" className="underline underline-offset-4">
        Back to the pipeline
      </Link>
    </p>
  )
}

async function RunSection({ params }: RunParams) {
  await connection()
  const runId = runIdSchema.safeParse((await params).runId)
  if (!runId.success) return <NotFound />
  const detail = readDatabase((tx) => ({ found: loadRunDetail(tx, runId.data, DEFAULTS.dashboard.importIssueLimit) }))
  if (detail === null) return <SetupNeeded />
  if (detail.found === null) return <NotFound />
  const { run, jobs, sheets, activity } = detail.found
  const { statusPollMs, idleRunPollMs } = DEFAULTS.dashboard
  const took = run.finishedAt === null ? null : formatDuration(run.finishedAt - run.startedAt)
  return (
    <div className="flex flex-col gap-8">
      <p role="status" className="text-sm">
        Run {run.id} for {run.categoryName}: {RUN_STATUS_LABELS[run.status]}. Started {formatDateTime(run.startedAt)}
        {took === null ? '.' : `, took ${took}.`}
      </p>
      <RunAutoRefresh runId={run.id} activity={activity} pollMs={activity.isBusy ? statusPollMs : idleRunPollMs} />
      <section aria-labelledby="sheets-heading" className="flex flex-col gap-3">
        <h2 id="sheets-heading" className="text-lg font-medium">
          Price sheets
        </h2>
        <SheetReports sheets={sheets} />
      </section>
      <section aria-labelledby="jobs-heading" className="flex flex-col gap-3">
        <h2 id="jobs-heading" className="text-lg font-medium">
          Jobs
        </h2>
        <RunJobs jobs={jobs} />
      </section>
      <p className="text-sm">
        <Link href="/" className="underline underline-offset-4">
          Back to the pipeline
        </Link>
      </p>
    </div>
  )
}

export default function RunPage({ params }: RunParams) {
  return (
    <>
      <PageHeader title="Run details" description="What each job of this run did, and what was wrong with any price sheet it read, row by row." />
      <Suspense fallback={<LoadingNote label="Loading the run" />}>
        <RunSection params={params} />
      </Suspense>
    </>
  )
}
