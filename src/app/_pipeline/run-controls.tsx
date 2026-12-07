'use client'

import { LoaderCircle, Square } from 'lucide-react'
import { useActionState, useId } from 'react'
import { Button } from '@/components/ui/button'
import { cancelRunAction, startRunAction } from './actions'
import type { CallFacts } from './call-facts-text'
import { StartRunDialog } from './start-run-dialog'
import { type DashboardStatus, IDLE_ACTION_STATE } from './types'

/** Start a run when none is in progress, after a confirmation; cancel the one that is. */
export function RunControls({ status, calls }: Readonly<{ status: DashboardStatus; calls: CallFacts }>) {
  const [startState, startAction, isStarting] = useActionState(startRunAction, IDLE_ACTION_STATE)
  const [cancelState, cancelAction, isCancelPending] = useActionState(cancelRunAction, IDLE_ACTION_STATE)
  const formId = useId()
  const message = status.isActive ? cancelState.message : startState.message
  const hasWork = status.steps.some((step) => step.jobsTotal > 0)
  // A cancel waits for the worker to stop its task. If the worker has gone, asking again ends the run directly.
  const isWaitingOnWorker = status.isCancelling && status.workerRunning

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      {status.isActive && status.run !== null ? (
        <form key="cancel" action={cancelAction}>
          <input type="hidden" name="runId" value={status.run.id} />
          <Button type="submit" size="lg" variant="outline" disabled={isCancelPending || isWaitingOnWorker} aria-busy={isCancelPending || isWaitingOnWorker || undefined}>
            {isCancelPending || isWaitingOnWorker ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" data-icon="inline-start" /> : <Square aria-hidden="true" data-icon="inline-start" />}
            {isWaitingOnWorker ? 'Cancelling' : 'Cancel run'}
          </Button>
        </form>
      ) : (
        <>
          <form key="start" id={formId} action={startAction} hidden>
            <input type="hidden" name="category" value={status.category.slug} />
          </form>
          <StartRunDialog
            label={status.run === null ? 'Start run' : 'Start new run'}
            categoryName={status.category.name}
            formId={formId}
            isDisabled={!status.category.isActive || !hasWork}
            isPending={isStarting}
            workerRunning={status.workerRunning}
            calls={calls}
            sources={status.sources}
          />
        </>
      )}
      {message !== null && (
        <p role="alert" className="max-w-xs text-sm text-danger-text">
          {message}
        </p>
      )}
    </div>
  )
}
