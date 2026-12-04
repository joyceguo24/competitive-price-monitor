import { CircleAlert } from 'lucide-react'
import { Badge, StatusDot, type BadgeTone } from '@/components/ui/badge'
import { RowHeader, rowClass, tableClass, Td, Th, theadClass } from '@/components/ui/data-table'
import { STAGE_LABELS } from '@/core/runs/plan'
import type { JobStatus } from '@/core/runs/stepper'
import type { RunJob } from '@/db/queries/run-detail'
import { formatDuration } from '@/lib/format'
import { JOB_STATUS_LABELS, statLabel, statValue } from '../labels'
import { simulatedNote } from '../simulated-note'

const JOB_TONES: Readonly<Record<JobStatus, BadgeTone>> = {
  queued: 'info',
  running: 'info',
  succeeded: 'success',
  partial: 'warning',
  failed: 'danger',
  blocked: 'warning',
  cancelled: 'neutral',
}

const took = (job: RunJob): string =>
  job.startedAt === null || job.finishedAt === null ? '' : (formatDuration(job.finishedAt - job.startedAt) ?? '')

function Counts({ stats }: Readonly<{ stats: RunJob['stats'] }>) {
  const entries = Object.entries(stats)
  if (entries.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-1.5 text-xs text-muted-foreground">
      {entries.map(([key, value]) => (
        <li key={key} className="rounded-md border bg-muted/40 px-1.5 py-0.5">
          {statLabel(key)}: <span className="font-semibold text-foreground tabular-nums">{statValue(key, value)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Said under the counts of a step that rest on made-up data, so no count is read as a fact about real prices. */
function SimulatedCounts({ job }: Readonly<{ job: RunJob }>) {
  const note = simulatedNote(job.stage, job.stats)
  return note === null ? null : (
    <p role="note" className="mt-2 rounded-md border border-dashed border-simulated-border bg-simulated-bg px-2 py-1 text-xs text-simulated-text">
      {note}
    </p>
  )
}

/** Every job of a run, in the order it ran, with what it counted and why it stopped if it did. */
export function RunJobs({ jobs }: Readonly<{ jobs: readonly RunJob[] }>) {
  return (
    <div className="overflow-x-auto">
      <table className={tableClass}>
        <thead className={theadClass}>
          <tr>
            <Th scope="col">Job</Th>
            <Th scope="col">Retailer</Th>
            <Th scope="col">Result</Th>
            <Th scope="col" className="text-right">
              Took
            </Th>
            <Th scope="col">What happened</Th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.id} className={rowClass}>
              <RowHeader className="font-medium whitespace-nowrap">{STAGE_LABELS[job.stage]}</RowHeader>
              <Td className="whitespace-nowrap">{job.retailerName ?? 'All retailers'}</Td>
              <Td>
                <Badge tone={JOB_TONES[job.status]}>
                  <StatusDot tone={JOB_TONES[job.status]} />
                  {JOB_STATUS_LABELS[job.status]}
                </Badge>
              </Td>
              <Td className="text-right whitespace-nowrap tabular-nums">{took(job)}</Td>
              <Td className="min-w-72">
                <Counts stats={job.stats} />
                <SimulatedCounts job={job} />
                {job.errorCode !== null && (
                  <p className="mt-2 flex gap-1.5 text-xs break-words text-danger-text">
                    <CircleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />
                    <span className="min-w-0">
                      <span translate="no" className="font-mono">
                        {job.errorCode}
                      </span>
                      {job.errorDetail === null ? '' : `: ${job.errorDetail}`}
                    </span>
                  </p>
                )}
              </Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
