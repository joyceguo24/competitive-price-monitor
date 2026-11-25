import Link from 'next/link'
import type { RunStatus } from '@/core/runs/stepper'
import type { RunSummary } from '@/db/queries/pipeline-status'
import { formatDateTime, formatDuration } from '@/lib/format'

export const RUN_STATUS_LABELS: Readonly<Record<RunStatus, string>> = {
  running: 'Running',
  awaiting_decision: 'Waiting for a decision',
  succeeded: 'Succeeded',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

const TRIGGER_LABELS: Readonly<Record<RunSummary['trigger'], string>> = {
  manual: 'Started by hand',
  scheduled: 'Command line',
}

export function RunHistory({ history, asOf }: Readonly<{ history: readonly RunSummary[]; asOf: number }>) {
  if (history.length === 0) {
    return <p className="text-sm text-muted-foreground">No runs yet. Start one above.</p>
  }
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-muted-foreground">
        <tr>
          <th className="py-1 pr-4 font-normal">Run</th>
          <th className="py-1 pr-4 font-normal">Started</th>
          <th className="py-1 pr-4 font-normal">Took</th>
          <th className="py-1 pr-4 font-normal">How</th>
          <th className="py-1 pr-4 font-normal">Result</th>
        </tr>
      </thead>
      <tbody>
        {history.map((run) => (
          <tr key={run.id} className="border-t">
            <td className="py-1.5 pr-4 tabular-nums">
              <Link href={`/runs/${run.id}`} className="underline underline-offset-4" aria-label={`Details of run ${run.id}`}>
                {run.id}
              </Link>
            </td>
            <td className="py-1.5 pr-4">{formatDateTime(run.startedAt)}</td>
            <td className="py-1.5 pr-4 tabular-nums">{formatDuration((run.finishedAt ?? asOf) - run.startedAt)}</td>
            <td className="py-1.5 pr-4">{TRIGGER_LABELS[run.trigger]}</td>
            <td className="py-1.5">{RUN_STATUS_LABELS[run.status]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
