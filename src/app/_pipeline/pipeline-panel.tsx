'use client'

import { formatDateTime } from '@/lib/format'
import { RunControls } from './run-controls'
import { RUN_STATUS_LABELS, RunHistory } from './run-history'
import { Stepper } from './stepper'
import type { DashboardStatus } from './types'
import { useLiveStatus } from './use-live-status'

function describeRun(status: DashboardStatus): string {
  if (status.run === null) return `No run yet for ${status.category.name}.`
  const state = status.isCancelling ? 'Cancelling' : RUN_STATUS_LABELS[status.run.status]
  return `Run ${status.run.id}: ${state}. Started ${formatDateTime(status.run.startedAt)}.`
}

export function PipelinePanel({ initial, pollMs }: Readonly<{ initial: DashboardStatus; pollMs: number }>) {
  const { status, pollError } = useLiveStatus(initial, pollMs)
  const isWaitingForWorker = status.isActive && !status.workerRunning

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="run-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="run-heading" className="text-lg font-medium">
              {status.category.name}
            </h2>
            <p role="status" className="text-sm text-muted-foreground">
              {describeRun(status)}
            </p>
          </div>
          <RunControls status={status} />
        </div>
        {isWaitingForWorker && (
          <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm">
            The background worker is not running, so this run is waiting. Start it with{' '}
            <code className="font-mono">npm run dev</code> or <code className="font-mono">npm run worker</code>.
          </p>
        )}
        {pollError !== null && <p className="text-sm text-destructive">{pollError}</p>}
        <Stepper setup={status.setup} steps={status.steps} runId={status.run?.id ?? null} />
        <p className="text-xs text-muted-foreground">
          Collect reads Lowe&apos;s price sheets, collects Home Depot prices and normalizes every product. Match pairs
          our products with the competitor&apos;s. Compare sets each of our prices beside the competitor&apos;s price
          for the same product. Recommend proposes a price under each strategy. Costs and weekly units are simulated,
          so every margin and weekly figure is illustrative.
        </p>
      </section>
      <section aria-labelledby="history-heading">
        <h2 id="history-heading" className="mb-2 text-lg font-medium">
          Run history
        </h2>
        <RunHistory history={status.history} asOf={status.asOf} />
      </section>
    </div>
  )
}
