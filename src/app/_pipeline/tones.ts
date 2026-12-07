import type { BadgeTone } from '@/components/ui/badge'
import type { RunStatus, StepStatus, StepView } from '@/core/runs/stepper'

/** The colour of each state of a run and of a step. The state's name is always shown beside it. */

export const RUN_TONES: Readonly<Record<RunStatus, BadgeTone>> = {
  running: 'info',
  awaiting_decision: 'warning',
  succeeded: 'success',
  failed: 'danger',
  cancelled: 'neutral',
}

export const STEP_TONES: Readonly<Record<StepStatus, BadgeTone>> = {
  not_started: 'neutral',
  queued: 'info',
  running: 'info',
  stalled: 'warning',
  succeeded: 'success',
  failed: 'danger',
  blocked: 'warning',
  cancelled: 'neutral',
}

type Progress = Readonly<{ done: number; total: number }>

/**
 * How far a step has gone, for its bar: the finished jobs, plus the share of
 * the job in hand that its tasks say is done. It never runs past the whole.
 */
export function stepProgress(step: Pick<StepView, 'jobsDone' | 'jobsTotal' | 'taskDone' | 'taskTotal'>): Progress {
  const inHand = step.taskTotal === null || step.taskTotal <= 0 ? 0 : Math.min(1, step.taskDone / step.taskTotal)
  return { done: Math.min(step.jobsTotal, step.jobsDone + inHand), total: step.jobsTotal }
}
