import { DEFAULTS } from '@/config/defaults'
import { buildRunPlan } from '@/core/runs/plan'
import { type Db, type Executor, writeTransaction } from './connection'
import { DbError } from './errors'
import { createCategoryRepository } from './repositories/categories'
import { createFetchTaskRepository } from './repositories/fetch-tasks'
import { createJobRepository, type Job, type JobOutcome, type RunningJobRef } from './repositories/jobs'
import { createPipelineRunRepository, type PipelineRun } from './repositories/pipeline-runs'
import { createRecommendationRepository } from './repositories/recommendations'
import { createRetailerRepository } from './repositories/retailers'
import { createStrategyConfigRepository } from './repositories/strategy-configs'
import { findLiveWorker, findWorkerLease, type LivenessOptions } from './worker-lease'

/**
 * The run state machine (design doc 12). The web app starts and cancels runs
 * by writing rows here; the worker claims the jobs and reports their outcome.
 * Every transition is one write transaction.
 */

export const MAX_JOB_ATTEMPTS = 3

/** Creates a run for a category and queues the first job of its plan. */
export function startRun(db: Db, categorySlug: string, now: number, trigger: PipelineRun['trigger'] = 'manual'): PipelineRun {
  return writeTransaction(db, (tx) => {
    const category = createCategoryRepository(tx).findBySlug(categorySlug)
    if (category === null) throw new DbError('not_found', `Category "${categorySlug}" does not exist`)
    if (!category.isActive) throw new DbError('nothing_to_run', `Category "${category.name}" is switched off`)
    const runs = createPipelineRunRepository(tx)
    if (runs.findActiveByCategory(category.id) !== null) {
      throw new DbError('run_already_active', `A run for "${category.name}" is already in progress`)
    }
    const retailers = createRetailerRepository(tx)
      .findAll()
      .filter((retailer) => retailer.isActive)
    const plan = buildRunPlan(retailers)
    if (plan.length === 0) throw new DbError('nothing_to_run', 'No active retailer to collect from')
    const run = runs.create(
      {
        categoryId: category.id,
        trigger,
        config: {
          schema_version: 1,
          plan: [...plan],
          strategy_config_ids: createStrategyConfigRepository(tx)
            .findActive()
            .map((strategy) => strategy.id),
          defaults: structuredClone(DEFAULTS),
        },
      },
      now,
    )
    createJobRepository(tx).enqueue({ pipelineRunId: run.id, ...plan[0], planIndex: 0 }, now)
    return run
  })
}

/**
 * Cancels an active run. Queued jobs end at once. A running job held by a
 * live worker is flagged, and that worker ends it between tasks; until then
 * the run stays active. A running job nobody live holds (the worker died or
 * was stopped) is ended here, so a cancel never waits on a worker that is
 * not there.
 */
export function cancelRun(db: Db, runId: number, now: number, liveness: LivenessOptions = {}): PipelineRun {
  return writeTransaction(db, (tx) => {
    const runs = createPipelineRunRepository(tx)
    const jobs = createJobRepository(tx)
    const run = runs.findById(runId)
    if (run === null) throw new DbError('not_found', `Run ${runId} does not exist`)
    if (run.finishedAt !== null) throw new DbError('run_not_active', `Run ${runId} has already ended`)
    jobs.requestCancelForRun(runId)
    jobs.cancelQueuedForRun(runId, now)
    const liveWorkerId = findLiveWorker(tx, now, liveness)?.workerId ?? null
    const running = jobs.findRunning().filter((job) => job.pipelineRunId === runId)
    const abandoned = running.filter((job) => liveWorkerId === null || job.lockedBy !== liveWorkerId)
    abandoned.forEach((job) => jobs.endAbandoned(job.id, { status: 'cancelled' }, now))
    if (abandoned.length === running.length) runs.setStatus(runId, 'cancelled', now)
    return runs.findById(runId) ?? run
  })
}

/** An ended run with nothing queued or running, so a job can be added to it without racing its own jobs. */
function requireIdleEndedRun(tx: Executor, runId: number, activity: string): PipelineRun {
  const run = createPipelineRunRepository(tx).findById(runId)
  if (run === null) throw new DbError('not_found', `Run ${runId} does not exist`)
  if (run.finishedAt === null) throw new DbError('run_already_active', `Run ${runId} is still in progress`)
  if (createJobRepository(tx).findByRun(runId).some((job) => job.status === 'queued' || job.status === 'running')) {
    throw new DbError('run_already_active', `Run ${runId} is already being ${activity}`)
  }
  return run
}

/**
 * Queues the parsing of an ended run's archived responses again: one parse
 * job for each retailer whose responses came from a data API. Parsing reads
 * the archive, so no call is made. The run stays ended as it was; the jobs
 * are added to it and its page shows what they did. This is how a run whose
 * collection failed part-way still gives up the prices it did collect.
 */
export function queueReparse(db: Db, runId: number, now: number): readonly Job[] {
  return writeTransaction(db, (tx) => {
    const run = requireIdleEndedRun(tx, runId, 'parsed again')
    const jobs = createJobRepository(tx)
    const retailers = createRetailerRepository(tx)
    const tasks = createFetchTaskRepository(tx)
    const steps = run.config.plan.flatMap((step, planIndex) => {
      if (step.stage !== 'extract' || step.retailerId === null) return []
      const retailer = retailers.findById(step.retailerId)
      // A price sheet is imported once, by its content: only responses fetched from a data API or a retailer's own site are parsed again.
      if (retailer === null || retailer.acquireMode === 'import') return []
      const hasArchive = tasks.findByRun(runId, retailer.id).some((task) => task.status === 'done')
      return hasArchive ? [{ stage: step.stage, retailerId: retailer.id, planIndex }] : []
    })
    if (steps.length === 0) throw new DbError('nothing_to_run', `Run ${runId} has no archived responses to parse`)
    return steps.map((step) => jobs.enqueue({ pipelineRunId: runId, ...step }, now))
  })
}

/**
 * Queues the normalizing of every product again: one normalize job for each
 * retailer in an ended run's plan. Normalizing reads the stored titles and
 * specification tables, so no call is made, and it writes only the products
 * whose result changed. Use it after a rule or dictionary change. The run
 * stays ended as it was; the jobs are added to it.
 */
export function queueRenormalize(db: Db, runId: number, now: number): readonly Job[] {
  return writeTransaction(db, (tx) => {
    const run = requireIdleEndedRun(tx, runId, 'normalized again')
    const jobs = createJobRepository(tx)
    const steps = run.config.plan.flatMap((step, planIndex) =>
      step.stage === 'normalize' && step.retailerId !== null ? [{ stage: step.stage, retailerId: step.retailerId, planIndex }] : [],
    )
    if (steps.length === 0) throw new DbError('nothing_to_run', `Run ${runId} has no normalize step`)
    return steps.map((step) => jobs.enqueue({ pipelineRunId: runId, ...step }, now))
  })
}

/**
 * Queues the matching of every product again: the match job of an ended
 * run's plan. Matching reads the normalized attributes, so it writes only the
 * pairs whose result changed and never a pair a person decided. Use it after
 * a rule change, or to retry pairs the adjudicator could not answer. The run
 * stays ended as it was; the job is added to it.
 */
export function queueRematch(db: Db, runId: number, now: number): readonly Job[] {
  return writeTransaction(db, (tx) => {
    const run = requireIdleEndedRun(tx, runId, 'matched again')
    const jobs = createJobRepository(tx)
    const steps = run.config.plan.flatMap((step, planIndex) => (step.stage === 'match' ? [{ stage: step.stage, retailerId: step.retailerId, planIndex }] : []))
    if (steps.length === 0) throw new DbError('nothing_to_run', `Run ${runId} has no match step`)
    return steps.map((step) => jobs.enqueue({ pipelineRunId: runId, ...step }, now))
  })
}

/** The steps after matching, in the order they run. */
const RECOMPARE_STAGES: readonly string[] = ['simulate_costs', 'compare', 'recommend']

/**
 * Queues the comparison of an ended run again: its cost, compare and
 * recommend jobs. They read what is on file (the run's prices, the matches as
 * they stand now, the cost file) and call nothing, so no price is collected
 * and no call is spent. The run's comparisons, recommendations and figures
 * are replaced; the recommendations use the strategies active now. Use it
 * after a match review or a change to a strategy or a rule. The run stays
 * ended as it was; the jobs are added to it and run in this order.
 */
export function queueRecompare(db: Db, runId: number, now: number): readonly Job[] {
  return writeTransaction(db, (tx) => {
    const run = requireIdleEndedRun(tx, runId, 'compared again')
    // The compare step would refuse too; said here, nothing is queued and the cost file is not touched.
    if (createRecommendationRepository(tx).countDecidedByRun(runId) > 0) {
      throw new DbError('recommendations_decided', `Run ${runId} has recommendations a person accepted or dismissed. Comparing it again would discard them: start a new run instead`)
    }
    const jobs = createJobRepository(tx)
    const steps = run.config.plan.flatMap((step, planIndex) => (RECOMPARE_STAGES.includes(step.stage) ? [{ stage: step.stage, retailerId: step.retailerId, planIndex }] : []))
    if (!steps.some((step) => step.stage === 'compare')) throw new DbError('nothing_to_run', `Run ${runId} has no compare step`)
    return steps.map((step) => jobs.enqueue({ pipelineRunId: runId, ...step }, now))
  })
}

function advanceRun(tx: Executor, job: Job, now: number): void {
  const runs = createPipelineRunRepository(tx)
  const run = runs.findById(job.pipelineRunId)
  if (run === null || run.finishedAt !== null) return
  if (job.status === 'cancelled' || job.cancelRequested) {
    runs.setStatus(run.id, 'cancelled', now)
    return
  }
  if (job.status === 'failed') {
    runs.setStatus(run.id, 'failed', now)
    return
  }
  if (job.status === 'blocked') {
    runs.setStatus(run.id, 'awaiting_decision', now)
    return
  }
  const nextIndex = job.planIndex + 1
  const next = run.config.plan[nextIndex]
  if (next === undefined) {
    runs.setStatus(run.id, 'succeeded', now)
    return
  }
  createJobRepository(tx).enqueue(
    { pipelineRunId: run.id, stage: next.stage, retailerId: next.retailerId, planIndex: nextIndex },
    now,
  )
}

/**
 * Records a job's outcome and moves its run on: the next job is queued, or
 * the run ends. Returns null when the job was no longer held by this worker
 * (it was recovered after a crash), in which case nothing changes.
 */
export function completeJob(db: Db, jobId: number, workerId: string, outcome: JobOutcome, now: number): Job | null {
  return writeTransaction(db, (tx) => {
    const finished = createJobRepository(tx).finish(jobId, workerId, outcome, now)
    if (finished !== null) advanceRun(tx, finished, now)
    return finished
  })
}

const holdsLease = (tx: Executor, workerId: string): boolean => findWorkerLease(tx)?.workerId === workerId

export type RecoverySummary = Readonly<{ requeued: number; failed: number; cancelled: number }>

type RecoveryOutcome = keyof RecoverySummary

/** Decides what becomes of each running job that no worker is working on any more. */
function recoverJobs(tx: Executor, abandoned: readonly RunningJobRef[], now: number): RecoverySummary {
  const jobs = createJobRepository(tx)
  const runs = createPipelineRunRepository(tx)
  const outcomes = abandoned.map((job): RecoveryOutcome => {
    if (job.cancelRequested) {
      jobs.endAbandoned(job.id, { status: 'cancelled' }, now)
      runs.setStatus(job.pipelineRunId, 'cancelled', now)
      return 'cancelled'
    }
    if (job.attempt < MAX_JOB_ATTEMPTS) {
      jobs.requeueOrphan(job.id)
      return 'requeued'
    }
    const errorDetail = `This job was started ${MAX_JOB_ATTEMPTS} times without finishing`
    jobs.endAbandoned(job.id, { status: 'failed', errorCode: 'max_attempts', errorDetail }, now)
    runs.setStatus(job.pipelineRunId, 'failed', now)
    return 'failed'
  })
  const count = (wanted: RecoveryOutcome) => outcomes.filter((outcome) => outcome === wanted).length
  return { requeued: count('requeued'), failed: count('failed'), cancelled: count('cancelled') }
}

/**
 * Called once when a worker starts, after it has taken the lease. With a
 * single worker, a job still marked running belongs to a worker that died.
 * It goes back to the queue with one more attempt, or fails after the last
 * attempt. A job whose run was being cancelled is cancelled instead.
 */
export function recoverOrphanedJobs(db: Db, now: number): RecoverySummary {
  return writeTransaction(db, (tx) => recoverJobs(tx, createJobRepository(tx).findRunning(), now))
}

/**
 * The same, for jobs one worker still holds after a turn of its own failed
 * partway. Each such requeue spends an attempt, so a job that keeps failing
 * this way ends failed instead of running forever.
 */
export function recoverHeldJobs(db: Db, workerId: string, now: number): RecoverySummary {
  return writeTransaction(db, (tx) => {
    // A worker that has lost the lease writes nothing: its jobs are the new holder's to recover.
    if (!holdsLease(tx, workerId)) return { requeued: 0, failed: 0, cancelled: 0 }
    const held = createJobRepository(tx)
      .findRunning()
      .filter((job) => job.lockedBy === workerId)
    return recoverJobs(tx, held, now)
  })
}

/**
 * Fails every job a worker holds, and their runs, reading nothing that could
 * itself be unreadable. Used when a claimed job's stored parameters are
 * corrupt, or when its outcome could not be recorded the normal way:
 * retrying would fail the same way forever.
 */
export function failHeldJobs(db: Db, workerId: string, errorCode: string, errorDetail: string, now: number): number {
  return writeTransaction(db, (tx) => {
    if (!holdsLease(tx, workerId)) return 0
    const jobs = createJobRepository(tx)
    const held = jobs.findRunning().filter((job) => job.lockedBy === workerId)
    held.forEach((job) => {
      jobs.endAbandoned(job.id, { status: 'failed', errorCode, errorDetail }, now)
      createPipelineRunRepository(tx).setStatus(job.pipelineRunId, 'failed', now)
    })
    return held.length
  })
}

export type ReleaseOutcome = 'released' | 'cancelled' | 'not_held'

/**
 * Hands a held job back to the queue on a clean shutdown. If its run was
 * being cancelled, the job is cancelled instead, so the cancel is not left
 * waiting for the next worker.
 */
export function releaseJob(db: Db, jobId: number, workerId: string, now: number): ReleaseOutcome {
  return writeTransaction(db, (tx) => {
    const jobs = createJobRepository(tx)
    if (!jobs.isCancelRequested(jobId)) return jobs.release(jobId, workerId) ? 'released' : 'not_held'
    const cancelled = jobs.finish(jobId, workerId, { status: 'cancelled' }, now)
    if (cancelled === null) return 'not_held'
    advanceRun(tx, cancelled, now)
    return 'cancelled'
  })
}
