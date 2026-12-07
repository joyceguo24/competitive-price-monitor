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
  /** The time the step's jobs took, added up: see `measureDuration`. Null until one has started. */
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

const LIVE: readonly JobStatus[] = ['queued', 'running']

/**
 * The time one job took: from its first start to its finish, or to now while
 * it is still to be finished. A job that has not started took none, and
 * neither did a stopped job whose finish was never recorded: its time is not
 * known.
 *
 * A job keeps its first start when the worker hands it back, so a job that
 * was interrupted and taken up again counts the interruption as well. Only
 * the last heartbeat could tell the two apart, and handing a job back clears
 * it.
 */
function tookMs(job: JobSnapshot, now: number): number {
  if (job.startedAt === null) return 0
  const end = job.finishedAt ?? (LIVE.includes(job.status) ? now : job.startedAt)
  return Math.max(0, end - job.startedAt)
}

/**
 * The time a step's jobs took, added up: every job at the step's positions,
 * a job done again later with one of the re-do commands included. The waits
 * between one job and the next are left out, so the hours between a run and
 * a job of it done again are not counted, and neither is the moment the
 * worker takes to pick up the next job. After a re-do the sum can be a little
 * more than the run itself took. Null until a job of the step has started.
 */
function measureDuration(attempts: readonly JobSnapshot[], now: number): number | null {
  if (attempts.every((job) => job.startedAt === null)) return null
  return attempts.reduce((total, job) => total + tookMs(job, now), 0)
}

export function summarizeStepper(input: StepperInput): readonly StepView[] {
  const latest = latestByPlanIndex(input.jobs)
  return JOB_STEPS.map((key) => {
    const positions = input.plan.flatMap((step, index) => (step.step === key ? [index] : []))
    const jobs = positions.flatMap((index) => {
      const job = latest.get(index)
      return job === undefined ? [] : [job]
    })
    // Every job at the step's positions, the earlier attempts with the newest.
    const attempts = input.jobs.filter((job) => positions.includes(job.planIndex))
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
      durationMs: measureDuration(attempts, input.now),
      hasWarning: jobs.some((job) => job.status === 'partial'),
      errorCode: broken?.errorCode ?? null,
      errorDetail: broken?.errorDetail ?? null,
    }
  })
}
