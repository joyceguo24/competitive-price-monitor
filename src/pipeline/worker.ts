import { setTimeout as delay } from 'node:timers/promises'
import type { Db } from '@/db/connection'
import { DbError } from '@/db/errors'
import { recoverHeldJobs, recoverOrphanedJobs } from '@/db/run-control'
import {
  acquireWorkerLease,
  type LivenessOptions,
  releaseWorkerLease,
  renewWorkerLease,
  type WorkerLease,
} from '@/db/worker-lease'
import { describeError, type Logger } from '@/lib/logger'
import { createJobRunner, type RunTurn } from './job-runner'
import { type StageHandlers, StageUnresponsiveError } from './stage'

/**
 * The worker process body. It takes the single-worker lease, recovers jobs a
 * dead worker left behind, then runs jobs until it is told to stop.
 *
 * - `loop`: the long-lived worker. It waits for new jobs. If another worker
 *   holds the lease it stands by until the lease is free, and it returns to
 *   standby if it loses the lease. A failed turn, or a failure to take the
 *   lease or recover jobs, is logged and retried after a pause: one database
 *   hiccup must not end the worker.
 * - `drain`: the one-shot command. It works through everything queued, for
 *   every run, then stops. It refuses to start beside another worker, and a
 *   failed turn ends it with the error.
 *
 * In both modes a stage that will not stop ends the worker with an error,
 * because nothing short of ending the process can stop it.
 */

export type WorkerOptions = Readonly<{
  db: Db
  handlers: StageHandlers
  mode: 'loop' | 'drain'
  /** Aborted to request a clean shutdown. */
  signal: AbortSignal
  pollIntervalMs: number
  heartbeatIntervalMs: number
  jobTimeoutMs: number
  stageExitGraceMs: number
  log: Logger
  now?: () => number
  pid?: number
  liveness?: LivenessOptions
  /**
   * When set, the only jobs this worker may take. Whatever else is queued,
   * a collect job that would make paid calls included, is left where it is.
   */
  onlyJobIds?: readonly number[]
}>

export type WorkerSummary = Readonly<{
  jobsRun: number
  requeued: number
  failedOnRecovery: number
  cancelledOnRecovery: number
}>

type Session = Readonly<{ summary: WorkerSummary; leaseLost: boolean }>

const NOTHING_DONE: WorkerSummary = Object.freeze({ jobsRun: 0, requeued: 0, failedOnRecovery: 0, cancelledOnRecovery: 0 })

const add = (left: WorkerSummary, right: WorkerSummary): WorkerSummary => ({
  jobsRun: left.jobsRun + right.jobsRun,
  requeued: left.requeued + right.requeued,
  failedOnRecovery: left.failedOnRecovery + right.failedOnRecovery,
  cancelledOnRecovery: left.cancelledOnRecovery + right.cancelledOnRecovery,
})

/** Waits, but returns early when the worker is asked to stop. */
async function idle(ms: number, signal: AbortSignal): Promise<void> {
  try {
    await delay(ms, undefined, { signal })
  } catch {
    // Aborted: the loop sees the signal and ends.
  }
}

/** Takes the lease. In loop mode, waits while another worker holds it; returns null if stopped while waiting. */
async function takeLease(
  options: WorkerOptions,
  worker: Readonly<{ workerId: string; pid: number }>,
  now: () => number,
): Promise<WorkerLease | null> {
  let isWaiting = false
  while (!options.signal.aborted) {
    try {
      return acquireWorkerLease(options.db, worker, now(), options.liveness)
    } catch (error) {
      const isHeldByAnother = error instanceof DbError && error.code === 'worker_already_running'
      if (!isHeldByAnother || options.mode === 'drain') throw error
      if (!isWaiting) options.log.info('worker_standby', { pid: worker.pid, reason: error.message })
      isWaiting = true
      await idle(options.pollIntervalMs, options.signal)
    }
  }
  return null
}

/** Renews the lease on a timer. If the lease is gone, another worker has taken over and this one must stop working. */
function keepLease(options: WorkerOptions, workerId: string, now: () => number, onLost: () => void): NodeJS.Timeout {
  const timer = setInterval(() => {
    try {
      if (renewWorkerLease(options.db, workerId, now())) return
      options.log.error('worker_lease_lost', { workerId })
      onLost()
    } catch (error) {
      options.log.warn('worker_lease_renew_failed', { error: describeError(error) })
    }
  }, options.heartbeatIntervalMs)
  timer.unref()
  return timer
}

async function runTurns(options: WorkerOptions, runNext: () => Promise<RunTurn>, signal: AbortSignal): Promise<number> {
  let jobsRun = 0
  while (!signal.aborted) {
    let turn: RunTurn
    try {
      turn = await runNext()
    } catch (error) {
      if (options.mode === 'drain' || error instanceof StageUnresponsiveError) throw error
      options.log.error('worker_turn_failed', { error: describeError(error) })
      await idle(options.pollIntervalMs, signal)
      continue
    }
    if (turn !== 'idle') {
      jobsRun += 1
      continue
    }
    if (options.mode === 'drain') break
    await idle(options.pollIntervalMs, signal)
  }
  return jobsRun
}

/** On the way out, hand back anything still held and give up the lease. Never let cleanup hide the real error. */
function endSession(options: WorkerOptions, workerId: string, now: () => number): void {
  try {
    recoverHeldJobs(options.db, workerId, now())
    releaseWorkerLease(options.db, workerId)
  } catch (error) {
    options.log.warn('worker_cleanup_failed', { workerId, error: describeError(error) })
  }
}

/** One spell of holding the lease: from taking it until stopping or losing it. */
async function runSession(options: WorkerOptions, now: () => number, pid: number): Promise<Session> {
  const workerId = `worker-${pid}-${now()}`
  const lease = await takeLease(options, { workerId, pid }, now)
  if (lease === null) return { summary: NOTHING_DONE, leaseLost: false }
  const leaseLost = new AbortController()
  const signal = AbortSignal.any([options.signal, leaseLost.signal])
  const leaseTimer = keepLease(options, workerId, now, () => leaseLost.abort())
  try {
    const recovered = recoverOrphanedJobs(options.db, lease.startedAt)
    options.log.info('worker_started', { pid, mode: options.mode, ...recovered })
    const runner = createJobRunner({
      db: options.db,
      workerId,
      handlers: options.handlers,
      now,
      heartbeatIntervalMs: options.heartbeatIntervalMs,
      jobTimeoutMs: options.jobTimeoutMs,
      stageExitGraceMs: options.stageExitGraceMs,
      shouldStop: () => signal.aborted,
      onlyJobIds: options.onlyJobIds,
      log: options.log,
    })
    const jobsRun = await runTurns(options, runner.runNext, signal)
    options.log.info('worker_stopped', { pid, jobsRun })
    const summary = {
      jobsRun,
      requeued: recovered.requeued,
      failedOnRecovery: recovered.failed,
      cancelledOnRecovery: recovered.cancelled,
    }
    return { summary, leaseLost: leaseLost.signal.aborted }
  } finally {
    clearInterval(leaseTimer)
    endSession(options, workerId, now)
  }
}

export async function runWorker(options: WorkerOptions): Promise<WorkerSummary> {
  const now = options.now ?? Date.now
  const pid = options.pid ?? process.pid
  let total = NOTHING_DONE
  while (true) {
    try {
      const session = await runSession(options, now, pid)
      total = add(total, session.summary)
      const shouldStandBy = options.mode === 'loop' && session.leaseLost && !options.signal.aborted
      if (!shouldStandBy) return total
    } catch (error) {
      // The long-lived worker outlasts a database error while taking the lease or recovering jobs.
      if (options.mode === 'drain' || error instanceof StageUnresponsiveError) throw error
      options.log.error('worker_session_failed', { error: describeError(error) })
      if (options.signal.aborted) return total
      await idle(options.pollIntervalMs, options.signal)
    }
  }
}
