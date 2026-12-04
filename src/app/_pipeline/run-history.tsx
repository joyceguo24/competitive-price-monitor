import Link from 'next/link'
import { Badge, StatusDot } from '@/components/ui/badge'
import { Card, CardHeader } from '@/components/ui/card'
import { RowHeader, rowClass, tableClass, Td, Th, theadClass } from '@/components/ui/data-table'
import type { RunStatus } from '@/core/runs/stepper'
import type { RunSummary } from '@/db/queries/pipeline-status'
import { formatDateTime, formatDuration } from '@/lib/format'
import { RUN_TONES } from './tones'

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

function HistoryTable({ history, asOf }: Readonly<{ history: readonly RunSummary[]; asOf: number }>) {
  return (
    <div className="overflow-x-auto">
      <table className={tableClass}>
        <thead className={theadClass}>
          <tr>
            <Th scope="col">Run</Th>
            <Th scope="col">Started</Th>
            <Th scope="col" className="text-right">
              Took
            </Th>
            <Th scope="col">How</Th>
            <Th scope="col">Result</Th>
          </tr>
        </thead>
        <tbody>
          {history.map((run) => (
            <tr key={run.id} className={rowClass}>
              <RowHeader className="tabular-nums">
                <Link href={`/runs/${run.id}`} className="font-medium text-primary underline-offset-4 hover:underline" aria-label={`Details of run ${run.id}`}>
                  Run {run.id}
                </Link>
              </RowHeader>
              <Td className="whitespace-nowrap">{formatDateTime(run.startedAt)}</Td>
              <Td className="text-right whitespace-nowrap tabular-nums">{formatDuration((run.finishedAt ?? asOf) - run.startedAt)}</Td>
              <Td className="whitespace-nowrap text-muted-foreground">{TRIGGER_LABELS[run.trigger]}</Td>
              <Td>
                <Badge tone={RUN_TONES[run.status]}>
                  <StatusDot tone={RUN_TONES[run.status]} />
                  {RUN_STATUS_LABELS[run.status]}
                </Badge>
              </Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The latest runs, newest first, each linking to what its jobs did. */
export function RunHistory({ history, asOf }: Readonly<{ history: readonly RunSummary[]; asOf: number }>) {
  return (
    <Card as="section" aria-labelledby="history-heading">
      <CardHeader title="Run history" titleId="history-heading" description="The latest runs, newest first. Open one to see what each of its jobs did." />
      {history.length === 0 ? <p className="px-5 py-6 text-sm text-muted-foreground">No runs yet. Start one above.</p> : <HistoryTable history={history} asOf={asOf} />}
    </Card>
  )
}
