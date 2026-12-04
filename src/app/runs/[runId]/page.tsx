import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { z } from 'zod'
import { PageHeader } from '@/components/page-header'
import { Badge, StatusDot } from '@/components/ui/badge'
import { Callout } from '@/components/ui/callout'
import { Card, CardHeader } from '@/components/ui/card'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadRunDetail } from '@/db/queries/run-detail'
import { formatDateTime, formatDuration } from '@/lib/format'
import { readDatabase } from '../../_lib/web-data'
import { RUN_STATUS_LABELS } from '../../_pipeline/run-history'
import { RUN_TONES } from '../../_pipeline/tones'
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
    <Callout tone="warning" role="alert">
      <p>
        There is no run with that number. <Link href="/">Back to the pipeline</Link>
      </p>
    </Callout>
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
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-2 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">
            Run {run.id} · {run.categoryName}
          </h2>
          <Badge tone={RUN_TONES[run.status]}>
            <StatusDot tone={RUN_TONES[run.status]} />
            {RUN_STATUS_LABELS[run.status]}
          </Badge>
        </div>
        <p role="status" className="text-sm text-muted-foreground">
          Run {run.id} for {run.categoryName}: {RUN_STATUS_LABELS[run.status]}. Started {formatDateTime(run.startedAt)}
          {took === null ? '.' : `, took ${took}.`}
        </p>
        <RunAutoRefresh runId={run.id} activity={activity} pollMs={activity.isBusy ? statusPollMs : idleRunPollMs} />
      </Card>
      <section aria-labelledby="run-sheets-heading" className="flex flex-col gap-3">
        <h2 id="run-sheets-heading" className="text-base font-semibold">
          Price sheets
        </h2>
        <SheetReports sheets={sheets} />
      </section>
      <Card as="section" aria-labelledby="run-jobs-heading">
        <CardHeader title="Jobs" titleId="run-jobs-heading" description="Every job of the run in the order it ran, with what it counted and why it stopped if it did." />
        <RunJobs jobs={jobs} />
      </Card>
    </div>
  )
}

export default function RunPage({ params }: RunParams) {
  return (
    <>
      <PageHeader
        title="Run details"
        breadcrumbs={[{ href: '/', label: 'Pipeline' }]}
        description="What each job of this run did, and what was wrong with any price sheet it read, row by row."
      />
      <Suspense fallback={<LoadingNote label="Loading the run…" />}>
        <RunSection params={params} />
      </Suspense>
    </>
  )
}
