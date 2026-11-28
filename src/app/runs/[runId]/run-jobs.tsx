import { STAGE_LABELS } from '@/core/runs/plan'
import type { RunJob } from '@/db/queries/run-detail'
import { formatDuration } from '@/lib/format'
import { JOB_STATUS_LABELS, statLabel, statValue } from '../labels'
import { simulatedNote } from '../simulated-note'

const took = (job: RunJob): string =>
  job.startedAt === null || job.finishedAt === null ? '' : (formatDuration(job.finishedAt - job.startedAt) ?? '')

function Counts({ stats }: Readonly<{ stats: RunJob['stats'] }>) {
  const entries = Object.entries(stats)
  if (entries.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground">
      {entries.map(([key, value]) => (
        <li key={key}>
          {statLabel(key)}: <span className="tabular-nums text-foreground">{statValue(key, value)}</span>
        </li>
      ))}
    </ul>
  )
}

/** Said under the counts of a step that rest on made-up data, so no count is read as a fact about real prices. */
function SimulatedCounts({ job }: Readonly<{ job: RunJob }>) {
  const note = simulatedNote(job.stage, job.stats)
  return note === null ? null : (
    <p role="note" className="mt-0.5 text-xs">
      {note}
    </p>
  )
}

/** Every job of a run, in the order it ran, with what it counted and why it stopped if it did. */
export function RunJobs({ jobs }: Readonly<{ jobs: readonly RunJob[] }>) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-muted-foreground">
        <tr>
          <th scope="col" className="py-1 pr-4 font-normal">Job</th>
          <th scope="col" className="py-1 pr-4 font-normal">Retailer</th>
          <th scope="col" className="py-1 pr-4 font-normal">Result</th>
          <th scope="col" className="py-1 pr-4 font-normal">Took</th>
          <th scope="col" className="py-1 font-normal">What happened</th>
        </tr>
      </thead>
      <tbody>
        {jobs.map((job) => (
          <tr key={job.id} className="border-t align-top">
            <td className="py-1.5 pr-4">{STAGE_LABELS[job.stage]}</td>
            <td className="py-1.5 pr-4">{job.retailerName ?? 'All retailers'}</td>
            <td className="py-1.5 pr-4">{JOB_STATUS_LABELS[job.status]}</td>
            <td className="py-1.5 pr-4 tabular-nums">{took(job)}</td>
            <td className="py-1.5">
              <Counts stats={job.stats} />
              <SimulatedCounts job={job} />
              {job.errorCode !== null && (
                <p className="text-xs break-words">
                  <span className="font-mono">{job.errorCode}</span>
                  {job.errorDetail === null ? '' : `: ${job.errorDetail}`}
                </p>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
