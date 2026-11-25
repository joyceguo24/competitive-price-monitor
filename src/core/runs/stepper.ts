import { JOB_STEPS, type JobStage, type JobStepKey, type PlanStep, STEP_LABELS } from './plan'

/**
 * Turns a run's jobs into what the dashboard stepper shows. Pure: the web app
 * computes it from rows, so the stepper never holds state of its own.
 */

/** A running job with no heartbeat for this long is shown as stalled. */
export const STALL_AFTER_MS = 60_000

export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'partial', 'failed', 'blocked', 'cancelled'] as const
export type JobStatus = (typeof JOB_STATUSES)[number]

export const RUN_STATUSES = ['running', 'awaiting_decision', 'succeeded', 'failed', 'cancelled'] as const
export type RunStatus = (typeof RUN_STATUSES)[number]

export const ACTIVE_RUN_STATUSES: readonly RunStatus[] = ['running', 'awaiting_decision']

export type JobSnapshot = Readonly<{
  planIndex: number
  status: JobStatus
  progressDone: number
  progressTotal: number | null
  heartbeatAt: number | null
  startedAt: number | null
  finishedAt: number | null
  errorCode: string | null
  errorDetail: string | null
}>

export type StepStatus =
  | 'not_started'
  | 'queued'
  | 'running'
  | 'stalled'
  | 'succeeded'
  | 'failed'
  /** The source refused us; the run waits for a decision. */
  | 'blocked'
  | 'cancelled'

export type StepView = Readonly<{
  key: JobStepKey
  label: string
  status: StepStatus
  jobsDone: number
  jobsTotal: number
  /** The stage being worked right now, when one is. */
  currentStage: JobStage | null
  taskDone: number
  taskTotal: number | null
  durationMs: number | null
  /** True when a job ended partial: the step is done, with gaps. */
  hasWarning: boolean
  errorCode: string | null
  errorDetail: string | null
}>

export type StepperInput = Readonly<{
  plan: readonly PlanStep[]
  jobs: readonly JobSnapshot[]
  runStatus: RunStatus
  now: number
}>

const DONE: readonly JobStatus[] = ['succeeded', 'partial']
const BROKEN: readonly JobStatus[] = ['failed', 'blocked']

/** The newest job for each plan position: a retried position has more than one. */
function latestByPlanIndex(jobs: readonly JobSnapshot[]): ReadonlyMap<number, JobSnapshot> {
  return jobs.reduce((latest, job) => {
    const known = latest.get(job.planIndex)
    const isNewer = known === undefined || (job.startedAt ?? Infinity) >= (known.startedAt ?? Infinity)
    return isNewer ? new Map(latest).set(job.planIndex, job) : latest
  }, new Map<number, JobSnapshot>())
}

function resolveStatus(jobs: readonly JobSnapshot[], total: number, runStatus: RunStatus, now: number): StepStatus {
  const has = (wanted: readonly JobStatus[]) => jobs.some((job) => wanted.includes(job.status))
  if (has(['failed'])) return 'failed'
  if (has(['blocked'])) return 'blocked'
  if (has(['cancelled'])) return 'cancelled'
  const running = jobs.find((job) => job.status === 'running')
  if (running !== undefined) {
    return now - (running.heartbeatAt ?? now) > STALL_AFTER_MS ? 'stalled' : 'running'
  }
  if (has(['queued'])) return 'queued'
  const done = jobs.filter((job) => DONE.includes(job.status)).length
  if (done === 0) return 'not_started'
  if (done === total) return 'succeeded'
  // Between two jobs of the same step: nothing is queued for an instant.
  if (runStatus === 'cancelled') return 'cancelled'
  if (runStatus === 'failed') return 'failed'
  return 'running'
}

function measureDuration(jobs: readonly JobSnapshot[], status: StepStatus, now: number): number | null {
  const starts = jobs.flatMap((job) => (job.startedAt === null ? [] : [job.startedAt]))
  if (starts.length === 0) return null
  const isLive = status === 'running' || status === 'stalled' || status === 'queued'
  const ends = jobs.flatMap((job) => (job.finishedAt === null ? [] : [job.finishedAt]))
  const end = isLive || ends.length === 0 ? now : Math.max(...ends)
  return Math.max(0, end - Math.min(...starts))
}

export function summarizeStepper(input: StepperInput): readonly StepView[] {
  const latest = latestByPlanIndex(input.jobs)
  return JOB_STEPS.map((key) => {
    const positions = input.plan.flatMap((step, index) => (step.step === key ? [index] : []))
    const jobs = positions.flatMap((index) => {
      const job = latest.get(index)
      return job === undefined ? [] : [job]
    })
    const status = resolveStatus(jobs, positions.length, input.runStatus, input.now)
    const current = jobs.find((job) => job.status === 'running' || job.status === 'queued')
    const broken = jobs.find((job) => BROKEN.includes(job.status))
    return {
      key,
      label: STEP_LABELS[key],
      status,
      jobsDone: jobs.filter((job) => DONE.includes(job.status)).length,
      jobsTotal: positions.length,
      currentStage: current === undefined ? null : input.plan[current.planIndex].stage,
      taskDone: current?.progressDone ?? 0,
      taskTotal: current?.progressTotal ?? null,
      durationMs: measureDuration(jobs, status, input.now),
      hasWarning: jobs.some((job) => job.status === 'partial'),
      errorCode: broken?.errorCode ?? null,
      errorDetail: broken?.errorDetail ?? null,
    }
  })
}
