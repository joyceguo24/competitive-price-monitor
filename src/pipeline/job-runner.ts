import { setTimeout as delay } from 'node:timers/promises'
import type { Db } from '@/db/connection'
import { DbError } from '@/db/errors'
import { createJobRepository, type Job, type JobOutcome } from '@/db/repositories/jobs'
import { completeJob, failHeldJobs, recoverHeldJobs, releaseJob } from '@/db/run-control'
import { describeError, type Logger } from '@/lib/logger'
import { createJobControl, type JobControl } from './job-control'
import {
  type StageContext,
  type StageHandlers,
  StageInterrupt,
  type StageInterruptReason,
  type StageResult,
  StageUnresponsiveError,
} from './stage'

/**
 * Runs one job at a time (design doc 12.3): claim, watch over the stage
 * while it works, then record the outcome, which also moves the run on.
 */

export type JobRunnerDeps = Readonly<{
  db: Db
  workerId: string
  handlers: StageHandlers
  now: () => number
  heartbeatIntervalMs: number
  /** A job still running after this long is stopped and failed. */
  jobTimeoutMs: number
  /** How long a stage that was told to stop may take to actually return. */
  stageExitGraceMs: number
  /** True once the worker has been asked to stop. */
  shouldStop: () => boolean
  /** When set, the only jobs this worker may take; everything else stays queued. */
  onlyJobIds?: readonly number[]
  log: Logger
}>

/** What happened on one turn: nothing to do, the job was handed back or lost, or its final status. */
export type RunTurn = 'idle' | 'released' | 'lost' | JobOutcome['status']

export type JobRunner = Readonly<{ runNext: () => Promise<RunTurn> }>

type Settlement = JobOutcome | 'released' | 'lost'

export function createJobRunner(deps: JobRunnerDeps): JobRunner {
  const jobs = createJobRepository(deps.db)

  /** A database hiccup while checking on the job must not be mistaken for a failure of the stage's own work. */
  const tolerate = <T>(what: string, job: Job, fallback: T, read: () => T): T => {
    try {
      return read()
    } catch (error) {
      deps.log.warn(what, { jobId: job.id, error: describeError(error) })
      return fallback
    }
  }

  const buildContext = (job: Job, control: JobControl): StageContext => ({
    job,
    signal: control.signal,
    checkpoint: () => {
      const isCancelled = tolerate('job_cancel_check_failed', job, false, () => jobs.isCancelRequested(job.id))
      // Every stop goes through the control, so `signal` is aborted for anything the stage started in parallel.
      if (isCancelled) control.interrupt('cancel')
      else if (deps.shouldStop()) control.interrupt('shutdown')
      const pending = control.pending()
      if (pending !== null) throw pending
    },
    reportProgress: (done, total) => {
      const isHeld = tolerate('job_progress_failed', job, true, () =>
        jobs.setProgress(job.id, deps.workerId, done, total, deps.now()),
      )
      if (!isHeld) control.interrupt('lost')
    },
  })

  const settlementFor = (reason: StageInterruptReason): Settlement => {
    if (reason === 'cancel') return { status: 'cancelled' }
    if (reason === 'timeout') {
      const errorDetail = `Stopped after running longer than ${deps.jobTimeoutMs} ms`
      return { status: 'failed', errorCode: 'job_timeout', errorDetail }
    }
    return reason === 'lost' ? 'lost' : 'released'
  }

  const startStage = (job: Job, context: StageContext): Promise<StageResult> => {
    const work = (async () => {
      context.checkpoint()
      return deps.handlers[job.stage](context)
    })()
    // If the stage is abandoned, whatever it throws later has nowhere to go.
    work.catch(() => undefined)
    return work
  }

  /** Waits for the stage, or for an interrupt, whichever comes first. */
  const awaitOutcome = async (job: Job, work: Promise<StageResult>, control: JobControl): Promise<Settlement> => {
    try {
      return await Promise.race([work, control.interrupted])
    } catch (error) {
      if (error instanceof StageInterrupt) return settlementFor(error.reason)
      deps.log.error('job_stage_error', { jobId: job.id, stage: job.stage, error: describeError(error) })
      return { status: 'failed', errorCode: 'stage_error', errorDetail: describeError(error) }
    }
  }

  /**
   * After an interrupt the stage has been told to stop but may still be
   * running. Taking the next job now would mean two stages working at once,
   * so wait for it. A stage that does not return within the grace period
   * cannot be stopped from here: the worker process has to end.
   */
  const awaitStageExit = async (job: Job, work: Promise<StageResult>, control: JobControl): Promise<void> => {
    if (control.pending() === null) return
    const timer = new AbortController()
    const exited = work.then(
      () => true,
      () => true,
    )
    const timedOut = delay(deps.stageExitGraceMs, false, { signal: timer.signal }).catch(() => false)
    const hasExited = await Promise.race([exited, timedOut])
    timer.abort()
    if (!hasExited) throw new StageUnresponsiveError(job.stage, deps.stageExitGraceMs)
  }

  /**
   * Each beat proves the worker is alive, and notices a cancel, a lost job or
   * a stop request even if the stage is stuck. A stage normally stops sooner,
   * at its own next checkpoint; this is the backstop, so a clean shutdown
   * waits at most one beat for the task in hand.
   */
  const watch = (job: Job, control: JobControl): void => {
    try {
      if (!jobs.heartbeat(job.id, deps.workerId, deps.now())) control.interrupt('lost')
      else if (jobs.isCancelRequested(job.id)) control.interrupt('cancel')
      else if (deps.shouldStop()) control.interrupt('shutdown')
    } catch (error) {
      // A missed beat only makes the job look stalled for a moment; never crash the stage for it.
      deps.log.warn('job_heartbeat_failed', { jobId: job.id, error: describeError(error) })
    }
  }

  /** One more try before giving up: a database that was only busy for a moment must not fail a finished job. */
  const completeWithRetry = (job: Job, outcome: JobOutcome): Job | null => {
    try {
      return completeJob(deps.db, job.id, deps.workerId, outcome, deps.now())
    } catch (error) {
      deps.log.warn('job_complete_retry', { jobId: job.id, error: describeError(error) })
      return completeJob(deps.db, job.id, deps.workerId, outcome, deps.now())
    }
  }

  const record = (job: Job, outcome: JobOutcome): RunTurn => {
    const fields = { jobId: job.id, stage: job.stage }
    try {
      const finished = completeWithRetry(job, outcome)
      if (finished === null) deps.log.warn('job_no_longer_held', fields)
      else deps.log.info('job_finished', { ...fields, status: outcome.status })
      return finished === null ? 'lost' : outcome.status
    } catch (error) {
      // The outcome could not be stored or the run could not be moved on.
      // Fail the job and its run by the simplest path, which reads nothing
      // that might itself be unreadable; never leave it to be run again.
      deps.log.error('job_complete_failed', { ...fields, error: describeError(error) })
      const failed = failHeldJobs(deps.db, deps.workerId, 'complete_failed', describeError(error), deps.now())
      return failed === 0 ? 'lost' : 'failed'
    }
  }

  const settle = (job: Job, settlement: Settlement): RunTurn => {
    if (settlement === 'lost') {
      deps.log.warn('job_lost', { jobId: job.id, stage: job.stage })
      return 'lost'
    }
    if (settlement !== 'released') return record(job, settlement)
    const outcome = releaseJob(deps.db, job.id, deps.workerId, deps.now())
    deps.log.info('job_released', { jobId: job.id, stage: job.stage, outcome })
    return outcome === 'cancelled' ? 'cancelled' : 'released'
  }

  const claim = (): Job | null => {
    try {
      return jobs.claimNext(deps.workerId, deps.now(), deps.onlyJobIds)
    } catch (error) {
      // The job was claimed but its stored parameters cannot be read. Fail it, or it would be retried forever.
      if (error instanceof DbError && error.code === 'invalid_json_column') {
        failHeldJobs(deps.db, deps.workerId, 'invalid_params', describeError(error), deps.now())
      }
      throw error
    }
  }

  return Object.freeze({
    runNext: async () => {
      // A job still held from a turn that failed partway goes back to the queue, at the cost of an attempt.
      const hasLeftover = jobs.findRunning().some((held) => held.lockedBy === deps.workerId)
      if (hasLeftover) recoverHeldJobs(deps.db, deps.workerId, deps.now())
      const job = claim()
      if (job === null) return 'idle'
      deps.log.info('job_claimed', { jobId: job.id, runId: job.pipelineRunId, stage: job.stage, attempt: job.attempt })
      const control = createJobControl()
      const beat = setInterval(() => watch(job, control), deps.heartbeatIntervalMs)
      const limit = setTimeout(() => control.interrupt('timeout'), deps.jobTimeoutMs)
      beat.unref()
      limit.unref()
      try {
        const work = startStage(job, buildContext(job, control))
        try {
          return settle(job, await awaitOutcome(job, work, control))
        } finally {
          // Even when settling failed: the next turn must never start beside a stage that is still running.
          await awaitStageExit(job, work, control)
        }
      } finally {
        clearInterval(beat)
        clearTimeout(limit)
      }
    },
  })
}
