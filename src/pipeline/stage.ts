import type { JobStage } from '@/core/runs/plan'
import type { Job, JobOutcome } from '@/db/repositories/jobs'

/**
 * The contract between the job runner and a pipeline stage. A stage does its
 * work in small tasks and calls `checkpoint()` between them, which is where a
 * cancel or a shutdown takes effect.
 *
 * Rules for a stage:
 * - Pass `signal` to every network call, so a cancel or the job timeout can
 *   stop a request that is hanging, and return promptly once it is aborted.
 *   A stage that does not return in time forces the whole worker to stop.
 * - Check `signal.aborted` before every write. Once it is aborted the job is
 *   no longer this worker's, and another worker may already be redoing it.
 * - Never put a secret in a thrown error's message or in `errorDetail` (an
 *   API key, a URL carrying one, a raw response body): both are stored on the
 *   job and shown on the dashboard.
 * - Be idempotent: a job can run again after a crash or a lost lease.
 */

export type StageInterruptReason =
  /** The run was cancelled. */
  | 'cancel'
  /** The worker is stopping; the job goes back to the queue. */
  | 'shutdown'
  /** The job was taken back while we worked; stop and write nothing. */
  | 'lost'
  /** The job ran longer than the per-job limit. */
  | 'timeout'

/** Thrown by `checkpoint()`. Stages let it pass through; the runner handles it. */
export class StageInterrupt extends Error {
  readonly reason: StageInterruptReason

  constructor(reason: StageInterruptReason) {
    super(`Stage interrupted: ${reason}`)
    this.name = 'StageInterrupt'
    this.reason = reason
  }
}

/** A stage was told to stop and did not return. It cannot be stopped from inside the process. */
export class StageUnresponsiveError extends Error {
  constructor(stage: JobStage, graceMs: number) {
    super(`The ${stage} stage did not stop within ${graceMs} ms of being told to; the worker must restart`)
    this.name = 'StageUnresponsiveError'
  }
}

export type StageContext = Readonly<{
  job: Job
  /** Throws StageInterrupt when the job must stop. Call it between tasks. */
  checkpoint: () => void
  reportProgress: (done: number, total: number | null) => void
  /** Aborted when the job is cancelled, lost or timed out, or when a shutdown can wait no longer. */
  signal: AbortSignal
}>

export type StageResult = Readonly<{
  status: Exclude<JobOutcome['status'], 'cancelled'>
  stats?: Readonly<Record<string, number>>
  errorCode?: string
  errorDetail?: string
}>

export type StageHandler = (context: StageContext) => Promise<StageResult>
export type StageHandlers = Readonly<Record<JobStage, StageHandler>>
