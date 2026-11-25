'use client'

import { useActionState } from 'react'
import { Button } from '@/components/ui/button'
import { cancelRunAction, startRunAction } from './actions'
import { type DashboardStatus, IDLE_ACTION_STATE } from './types'

/** Start a run when none is in progress; cancel the one that is. */
export function RunControls({ status }: Readonly<{ status: DashboardStatus }>) {
  const [startState, startAction, isStarting] = useActionState(startRunAction, IDLE_ACTION_STATE)
  const [cancelState, cancelAction, isCancelPending] = useActionState(cancelRunAction, IDLE_ACTION_STATE)
  const message = status.isActive ? cancelState.message : startState.message
  const hasWork = status.steps.some((step) => step.jobsTotal > 0)
  // A cancel waits for the worker to stop its task. If the worker has gone, asking again ends the run directly.
  const isWaitingOnWorker = status.isCancelling && status.workerRunning

  return (
    <div className="flex flex-wrap items-center gap-3">
      {status.isActive && status.run !== null ? (
        <form key="cancel" action={cancelAction}>
          <input type="hidden" name="runId" value={status.run.id} />
          <Button type="submit" variant="outline" disabled={isCancelPending || isWaitingOnWorker}>
            {isWaitingOnWorker ? 'Cancelling' : 'Cancel run'}
          </Button>
        </form>
      ) : (
        <form key="start" action={startAction}>
          <input type="hidden" name="category" value={status.category.slug} />
          <Button type="submit" disabled={isStarting || !status.category.isActive || !hasWork}>
            {status.run === null ? 'Start run' : 'Start new run'}
          </Button>
        </form>
      )}
      {message !== null && (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      )}
    </div>
  )
}
