'use client'

import { useRouter } from 'next/navigation'
import { type ReactNode, useEffect, useRef } from 'react'
import { Badge, StatusDot } from '@/components/ui/badge'
import { Callout } from '@/components/ui/callout'
import { Card } from '@/components/ui/card'
import { formatDateTime } from '@/lib/format'
import type { CallFacts } from './call-facts-text'
import { RunControls } from './run-controls'
import { RUN_STATUS_LABELS, RunHistory } from './run-history'
import { collectingText } from './sources-text'
import { Stepper } from './stepper'
import { RUN_TONES } from './tones'
import { type DashboardStatus, RUN_HEADING_ID } from './types'
import { useLiveStatus } from './use-live-status'

function describeRun(status: DashboardStatus): string {
  if (status.run === null) return `No run yet for ${status.category.name}.`
  const state = status.isCancelling ? 'Cancelling' : RUN_STATUS_LABELS[status.run.status]
  return `Run ${status.run.id}: ${state}. Started ${formatDateTime(status.run.startedAt)}.`
}

const CODE = 'rounded bg-card/70 px-1 py-0.5 font-mono text-[0.8125rem]'

function WorkerLine({ isRunning }: Readonly<{ isRunning: boolean }>) {
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <StatusDot tone={isRunning ? 'success' : 'warning'} />
      {isRunning ? 'Background worker running' : 'Background worker stopped: a run you start waits until it runs'}
    </p>
  )
}

/** The latest run in a card: its state, the worker, and the one action that fits it. */
function RunCard({ status, pollError, calls }: Readonly<{ status: DashboardStatus; pollError: string | null; calls: CallFacts }>) {
  const isWaitingForWorker = status.isActive && !status.workerRunning
  const tone = status.run === null ? 'neutral' : RUN_TONES[status.run.status]
  return (
    <Card as="section" aria-labelledby={RUN_HEADING_ID} className="flex flex-col gap-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* It takes the focus once a run is started here, so the keyboard is beside the Cancel button rather than at the top of the page. */}
            <h2 id={RUN_HEADING_ID} tabIndex={-1} className="text-lg font-semibold">
              {status.category.name}
            </h2>
            {status.run === null ? null : (
              <Badge tone={status.isCancelling ? 'warning' : tone}>
                <StatusDot tone={status.isCancelling ? 'warning' : tone} />
                {status.isCancelling ? 'Cancelling' : RUN_STATUS_LABELS[status.run.status]}
              </Badge>
            )}
          </div>
          <p role="status" className="text-sm text-muted-foreground">
            {describeRun(status)}
          </p>
          <WorkerLine isRunning={status.workerRunning} />
        </div>
        <RunControls status={status} calls={calls} />
      </div>
      {isWaitingForWorker && (
        <Callout tone="danger" role="alert">
          <p>
            The background worker is not running, so this run is waiting. Start it with <code translate="no" className={CODE}>npm run dev</code> or{' '}
            <code translate="no" className={CODE}>npm run worker</code>.
          </p>
        </Callout>
      )}
      {pollError !== null && (
        <Callout tone="warning">
          <p>{pollError}</p>
        </Callout>
      )}
    </Card>
  )
}

/** When a run ends, the rest of the page (its results) is read again: only the run's own status is polled. */
function useRefreshWhenRunEnds(isActive: boolean): void {
  const router = useRouter()
  const wasActive = useRef(isActive)
  useEffect(() => {
    if (wasActive.current && !isActive) router.refresh()
    wasActive.current = isActive
  }, [isActive, router])
}

type PanelProps = Readonly<{
  initial: DashboardStatus
  pollMs: number
  /** What a run spends from the data API, for the dialog that confirms a start. */
  calls: CallFacts
  /** What the latest compared run found, rendered on the server and shown under the run's card. */
  results?: ReactNode
}>

export function PipelinePanel({ initial, pollMs, calls, results }: PanelProps) {
  const { status, pollError } = useLiveStatus(initial, pollMs)
  useRefreshWhenRunEnds(status.isActive)

  return (
    <div className="flex flex-col gap-6">
      <RunCard status={status} pollError={pollError} calls={calls} />
      {results}
      <div className="flex flex-col gap-3">
        <Stepper setup={status.setup} steps={status.steps} runId={status.run?.id ?? null} />
        <Callout tone="neutral" title="How a run works">
          <p className="text-pretty text-muted-foreground">
            Collect {collectingText(status.sources)}, then normalizes every product. Match pairs our products with the competitor&apos;s. Compare sets each of our prices beside the competitor&apos;s price for the same product.
            Recommend proposes a price under each strategy. Costs and weekly units are simulated, so every margin and weekly figure is illustrative.
          </p>
        </Callout>
      </div>
      <RunHistory history={status.history} asOf={status.asOf} />
    </div>
  )
}
