import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import type { JobStage } from '@/core/runs/plan'
import type { JobStatus } from '@/core/runs/stepper'
import type { Executor } from '../connection'
import { jobParamsSchema, parseJsonColumn, serializeJsonColumn } from '../json-columns'
import { jobs } from '../schema'

export type Job = Readonly<{
  id: number
  pipelineRunId: number
  stage: JobStage
  retailerId: number | null
  /** Position in the run's plan. */
  planIndex: number
  status: JobStatus
  progressDone: number
  progressTotal: number | null
  errorCode: string | null
  errorDetail: string | null
  attempt: number
  cancelRequested: boolean
  lockedBy: string | null
  heartbeatAt: number | null
  queuedAt: number
  startedAt: number | null
  finishedAt: number | null
}>

export type JobOutcome = Readonly<{
  status: Exclude<JobStatus, 'queued' | 'running'>
  errorCode?: string | null
  errorDetail?: string | null
  stats?: Readonly<Record<string, number>>
}>

/** A job still marked running, read without parsing its stored JSON, so recovery cannot be stopped by one bad row. */
export type RunningJobRef = Readonly<{
  id: number
  pipelineRunId: number
  attempt: number
  cancelRequested: boolean
  lockedBy: string | null
}>

type JobRow = typeof jobs.$inferSelect

const MAX_ERROR_DETAIL_LENGTH = 2_000

/** A job going back to the queue starts over: no holder, no stale progress. */
const BACK_IN_QUEUE = { status: 'queued', lockedBy: null, heartbeatAt: null, progressDone: 0, progressTotal: null } as const

function toJob(row: JobRow): Job {
  return Object.freeze({
    id: row.id,
    pipelineRunId: row.pipelineRunId,
    stage: row.stage,
    retailerId: row.retailerId,
    planIndex: parseJsonColumn(jobParamsSchema, row.params ?? '', 'jobs.params').plan_index,
    status: row.status,
    progressDone: row.progressDone,
    progressTotal: row.progressTotal,
    errorCode: row.errorCode,
    errorDetail: row.errorDetail,
    attempt: row.attempt,
    cancelRequested: row.cancelRequested,
    lockedBy: row.lockedBy,
    heartbeatAt: row.heartbeatAt,
    queuedAt: row.queuedAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  })
}

/** No job has this id: it keeps an empty list of wanted jobs from matching every job. */
const NO_JOB_ID = 0

export function createJobRepository(executor: Executor) {
  /**
   * Fencing: a worker may claim or change a job only while it holds the
   * worker lease. The check is part of the same statement as the write, so a
   * worker whose lease was taken over cannot do anything from that instant,
   * even before it has noticed.
   */
  const holdsLease = (workerId: string) => sql`exists (select 1 from worker_lease wl where wl.worker_id = ${workerId})`

  /** Matches only the job this worker holds: a job taken back by recovery is no longer ours to change. */
  const heldBy = (jobId: number, workerId: string) =>
    and(eq(jobs.id, jobId), eq(jobs.status, 'running'), eq(jobs.lockedBy, workerId), holdsLease(workerId))

  return Object.freeze({
    enqueue: (
      input: Readonly<{ pipelineRunId: number; stage: JobStage; retailerId: number | null; planIndex: number }>,
      now: number,
    ): Job =>
      toJob(
        executor
          .insert(jobs)
          .values({
            pipelineRunId: input.pipelineRunId,
            stage: input.stage,
            retailerId: input.retailerId,
            params: serializeJsonColumn(
              jobParamsSchema,
              { schema_version: 1, plan_index: input.planIndex },
              'jobs.params',
            ),
            status: 'queued',
            queuedAt: now,
          })
          .returning()
          .get(),
      ),

    findById: (id: number): Job | null => {
      const row = executor.select().from(jobs).where(eq(jobs.id, id)).get()
      return row === undefined ? null : toJob(row)
    },

    findByRun: (pipelineRunId: number): readonly Job[] =>
      executor.select().from(jobs).where(eq(jobs.pipelineRunId, pipelineRunId)).orderBy(asc(jobs.id)).all().map(toJob),

    /**
     * Moves the oldest queued job to running in one atomic statement, so two
     * claimers can never take the same job. Only the lease holder can claim.
     * An acquire job is skipped while its retailer is in a block cooldown.
     * With `onlyJobIds`, no other job is ever taken.
     */
    claimNext: (workerId: string, now: number, onlyJobIds?: readonly number[]): Job | null => {
      const wanted =
        onlyJobIds === undefined
          ? sql``
          : sql`and j.id in (${sql.join(
              [NO_JOB_ID, ...onlyJobIds].map((id) => sql`${id}`),
              sql`, `,
            )})`
      const row = executor
        .update(jobs)
        .set({
          status: 'running',
          lockedBy: workerId,
          heartbeatAt: now,
          startedAt: sql`coalesce(${jobs.startedAt}, ${now})`,
        })
        .where(
          and(
            eq(
              jobs.id,
              sql`(select j.id from jobs j
                   where j.status = 'queued' ${wanted}
                     and not (j.stage = 'acquire' and j.retailer_id in
                       (select r.id from retailers r where r.blocked_until is not null and r.blocked_until > ${now}))
                   order by j.queued_at, j.id limit 1)`,
            ),
            holdsLease(workerId),
          ),
        )
        .returning()
        .get()
      return row === undefined ? null : toJob(row)
    },

    heartbeat: (jobId: number, workerId: string, now: number): boolean =>
      executor.update(jobs).set({ heartbeatAt: now }).where(heldBy(jobId, workerId)).run().changes === 1,

    setProgress: (jobId: number, workerId: string, done: number, total: number | null, now: number): boolean =>
      executor
        .update(jobs)
        .set({ progressDone: done, progressTotal: total, heartbeatAt: now })
        .where(heldBy(jobId, workerId))
        .run().changes === 1,

    isCancelRequested: (jobId: number): boolean =>
      executor.select({ flag: jobs.cancelRequested }).from(jobs).where(eq(jobs.id, jobId)).get()?.flag ?? false,

    /** Ends a job this worker holds. Returns null when the job is no longer ours. */
    finish: (jobId: number, workerId: string, outcome: JobOutcome, now: number): Job | null => {
      const row = executor
        .update(jobs)
        .set({
          status: outcome.status,
          errorCode: outcome.errorCode ?? null,
          errorDetail: outcome.errorDetail?.slice(0, MAX_ERROR_DETAIL_LENGTH) ?? null,
          stats: outcome.stats === undefined ? null : JSON.stringify({ schema_version: 1, ...outcome.stats }),
          lockedBy: null,
          finishedAt: now,
        })
        .where(heldBy(jobId, workerId))
        .returning()
        .get()
      return row === undefined ? null : toJob(row)
    },

    /** Hands a held job back to the queue on a clean shutdown. The attempt count is unchanged. */
    release: (jobId: number, workerId: string): boolean =>
      executor
        .update(jobs)
        .set({ ...BACK_IN_QUEUE })
        .where(heldBy(jobId, workerId))
        .run().changes === 1,

    /** Every job still marked running, whoever holds it. */
    findRunning: (): readonly RunningJobRef[] =>
      executor
        .select({
          id: jobs.id,
          pipelineRunId: jobs.pipelineRunId,
          attempt: jobs.attempt,
          cancelRequested: jobs.cancelRequested,
          lockedBy: jobs.lockedBy,
        })
        .from(jobs)
        .where(eq(jobs.status, 'running'))
        .orderBy(asc(jobs.id))
        .all(),

    /** Puts a job its worker abandoned back in the queue, spending one attempt. */
    requeueOrphan: (jobId: number): boolean =>
      executor
        .update(jobs)
        .set({ ...BACK_IN_QUEUE, attempt: sql`${jobs.attempt} + 1` })
        .where(and(eq(jobs.id, jobId), eq(jobs.status, 'running')))
        .run().changes === 1,

    /**
     * Ends a running job without its worker: the worker is gone, or must not
     * continue. A worker that is in fact still alive cannot undo this, because
     * every write it makes requires the job to be running and locked by it.
     */
    endAbandoned: (jobId: number, outcome: JobOutcome, now: number): boolean =>
      executor
        .update(jobs)
        .set({
          status: outcome.status,
          lockedBy: null,
          errorCode: outcome.errorCode ?? null,
          errorDetail: outcome.errorDetail?.slice(0, MAX_ERROR_DETAIL_LENGTH) ?? null,
          finishedAt: now,
        })
        .where(and(eq(jobs.id, jobId), eq(jobs.status, 'running')))
        .run().changes === 1,

    /** Flags a run's unfinished jobs. The worker sees the flag between tasks. */
    requestCancelForRun: (pipelineRunId: number): number =>
      executor
        .update(jobs)
        .set({ cancelRequested: true })
        .where(and(eq(jobs.pipelineRunId, pipelineRunId), inArray(jobs.status, ['queued', 'running'])))
        .run().changes,

    /** A queued job is held by nobody, so it can be cancelled on the spot. */
    cancelQueuedForRun: (pipelineRunId: number, now: number): number =>
      executor
        .update(jobs)
        .set({ status: 'cancelled', finishedAt: now })
        .where(and(eq(jobs.pipelineRunId, pipelineRunId), eq(jobs.status, 'queued')))
        .run().changes,
  })
}

export type JobRepository = ReturnType<typeof createJobRepository>
