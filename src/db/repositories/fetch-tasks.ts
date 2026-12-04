import { and, asc, between, desc, eq, gt, gte, inArray, lt, sql } from 'drizzle-orm'
import type { Executor } from '../connection'
import { fetchTasks, pipelineRuns, retailers } from '../schema'

export type FetchTask = Readonly<typeof fetchTasks.$inferSelect>

export type FetchTaskInput = Readonly<{
  pipelineRunId: number
  retailerId: number
  url: string
  kind: FetchTask['kind']
  productId?: number | null
}>

/** `httpStatus` is null for an imported file: nothing was called, so nothing counts against a call budget. */
export type FetchSuccess = Readonly<{ jobId: number; snapshotId: number; httpStatus: number | null; fetchedAt: number }>
export type FetchFailure = Readonly<{
  jobId: number
  status: 'failed' | 'blocked' | 'pending'
  outcomeCode: string
  httpStatus: number | null
  /** The archived response and when it arrived, when one arrived but could not be used. */
  snapshotId?: number
  fetchedAt?: number
}>

const HTTP_OK_FROM = 200
const HTTP_OK_TO = 299

/**
 * One row per call (or imported file) a run needs. Tasks belong to the run and
 * the retailer, not to a job, so a job that takes over an interrupted run sees
 * what is already done and never repeats it (design doc 5.5).
 */
export function createFetchTaskRepository(executor: Executor) {
  const scope = (pipelineRunId: number, retailerId: number) =>
    and(eq(fetchTasks.pipelineRunId, pipelineRunId), eq(fetchTasks.retailerId, retailerId))

  /** The retailers whose calls go through the data provider. */
  const viaProvider = () => executor.select({ id: retailers.id }).from(retailers).where(eq(retailers.acquireMode, 'api'))

  const findByUrl = (pipelineRunId: number, retailerId: number, url: string): FetchTask | null =>
    executor
      .select()
      .from(fetchTasks)
      .where(and(scope(pipelineRunId, retailerId), eq(fetchTasks.url, url)))
      .get() ?? null

  return Object.freeze({
    findByRun: (pipelineRunId: number, retailerId: number): readonly FetchTask[] =>
      executor.select().from(fetchTasks).where(scope(pipelineRunId, retailerId)).orderBy(asc(fetchTasks.id)).all(),

    findByUrl,

    /** Adds the task unless this run already has one for the same request. */
    ensure: (input: FetchTaskInput): FetchTask =>
      findByUrl(input.pipelineRunId, input.retailerId, input.url) ??
      executor
        .insert(fetchTasks)
        .values({ ...input, productId: input.productId ?? null })
        .returning()
        .get(),

    markDone: (id: number, success: FetchSuccess): void => {
      executor
        .update(fetchTasks)
        .set({
          status: 'done',
          jobId: success.jobId,
          snapshotId: success.snapshotId,
          httpStatus: success.httpStatus,
          outcomeCode: null,
          fetchedAt: success.fetchedAt,
          attempts: sql`${fetchTasks.attempts} + 1`,
        })
        .where(eq(fetchTasks.id, id))
        .run()
    },

    /** Settles a task that needed no work, such as a file whose content was imported before. */
    markSkipped: (id: number, skip: Readonly<{ jobId: number; outcomeCode: string }>): void => {
      executor
        .update(fetchTasks)
        .set({ status: 'skipped', jobId: skip.jobId, outcomeCode: skip.outcomeCode, httpStatus: null })
        .where(eq(fetchTasks.id, id))
        .run()
    },

    /** Records a call that did not produce a usable response. `pending` leaves the task to be tried by a later job. */
    markNotDone: (id: number, failure: FetchFailure): void => {
      executor
        .update(fetchTasks)
        .set({
          status: failure.status,
          jobId: failure.jobId,
          httpStatus: failure.httpStatus,
          outcomeCode: failure.outcomeCode,
          ...(failure.snapshotId === undefined ? {} : { snapshotId: failure.snapshotId }),
          ...(failure.fetchedAt === undefined ? {} : { fetchedAt: failure.fetchedAt }),
          attempts: sql`${fetchTasks.attempts} + 1`,
        })
        .where(eq(fetchTasks.id, id))
        .run()
    },

    /**
     * Calls the data provider answered since a moment: the local side of the
     * call budget. The quota belongs to the account, so every retailer's calls
     * through the provider count, and a response that could not be used was
     * still a billed search. A page read from a retailer's own site costs
     * nothing and is not counted.
     */
    countAnsweredSince: (since: number): number =>
      executor
        .select({ total: sql<number>`count(*)` })
        .from(fetchTasks)
        .where(and(between(fetchTasks.httpStatus, HTTP_OK_FROM, HTTP_OK_TO), gte(fetchTasks.fetchedAt, since), inArray(fetchTasks.retailerId, viaProvider())))
        .get()?.total ?? 0,

    /** When the data provider last answered a call, or null if it never has. */
    lastAnsweredAt: (): number | null =>
      executor
        .select({ latest: sql<number | null>`max(${fetchTasks.fetchedAt})` })
        .from(fetchTasks)
        .where(and(between(fetchTasks.httpStatus, HTTP_OK_FROM, HTTP_OK_TO), inArray(fetchTasks.retailerId, viaProvider())))
        .get()?.latest ?? null,

    /** When a request to this retailer last got an answer of any kind, or null if none ever did: the pace holds across jobs and runs. */
    lastRequestedAt: (retailerId: number): number | null =>
      executor
        .select({ latest: sql<number | null>`max(${fetchTasks.fetchedAt})` })
        .from(fetchTasks)
        .where(eq(fetchTasks.retailerId, retailerId))
        .get()?.latest ?? null,

    /** The runs, newest first, in which this retailer's request for this address was answered at or after a moment. */
    findRunsWithDone: (retailerId: number, url: string, since: number): readonly number[] =>
      executor
        .select({ pipelineRunId: fetchTasks.pipelineRunId })
        .from(fetchTasks)
        .where(and(eq(fetchTasks.retailerId, retailerId), eq(fetchTasks.url, url), eq(fetchTasks.status, 'done'), gte(fetchTasks.fetchedAt, since)))
        .orderBy(desc(fetchTasks.pipelineRunId))
        .all()
        .map((row) => row.pipelineRunId),

    /** True when a later run of the category has collected a search page for this retailer. */
    hasLaterListingRun: (retailerId: number, categoryId: number, afterRunId: number): boolean =>
      executor
        .select({ id: fetchTasks.id })
        .from(fetchTasks)
        .innerJoin(pipelineRuns, eq(pipelineRuns.id, fetchTasks.pipelineRunId))
        .where(
          and(
            eq(fetchTasks.retailerId, retailerId),
            eq(pipelineRuns.categoryId, categoryId),
            eq(fetchTasks.kind, 'listing'),
            eq(fetchTasks.status, 'done'),
            gt(fetchTasks.pipelineRunId, afterRunId),
          ),
        )
        .limit(1)
        .get() !== undefined,

    /**
     * Earlier runs of the same category whose every search page was collected,
     * newest first. Whether such a run reached the end of its search is for the
     * caller to judge from the pages themselves.
     */
    findEarlierListingRuns: (retailerId: number, categoryId: number, beforeRunId: number, limit: number): readonly number[] =>
      executor
        .select({ pipelineRunId: fetchTasks.pipelineRunId })
        .from(fetchTasks)
        .innerJoin(pipelineRuns, eq(pipelineRuns.id, fetchTasks.pipelineRunId))
        .where(
          and(
            eq(fetchTasks.retailerId, retailerId),
            eq(pipelineRuns.categoryId, categoryId),
            eq(fetchTasks.kind, 'listing'),
            lt(fetchTasks.pipelineRunId, beforeRunId),
          ),
        )
        .groupBy(fetchTasks.pipelineRunId)
        .having(sql`sum(${fetchTasks.status} <> 'done') = 0`)
        .orderBy(desc(fetchTasks.pipelineRunId))
        .limit(limit)
        .all()
        .map((row) => row.pipelineRunId),
  })
}

export type FetchTaskRepository = ReturnType<typeof createFetchTaskRepository>
