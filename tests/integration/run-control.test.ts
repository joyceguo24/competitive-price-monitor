import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DbError } from '@/db/errors'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createFetchTaskRepository } from '@/db/repositories/fetch-tasks'
import { createJobRepository } from '@/db/repositories/jobs'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { createRetailerRepository } from '@/db/repositories/retailers'
import {
  cancelRun,
  completeJob,
  failHeldJobs,
  MAX_JOB_ATTEMPTS,
  queueRecompare,
  queueRematch,
  queueRenormalize,
  queueReparse,
  recoverHeldJobs,
  recoverOrphanedJobs,
  releaseJob,
  startRun,
} from '@/db/run-control'
import { seedDatabase } from '@/db/seed'
import { acquireWorkerLease } from '@/db/worker-lease'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const WORKER = 'worker-a'
const PLAN_LENGTH = 10
const LEASE_TTL_MS = 60_000
const DEAD_PID = 2 ** 22 + 12345

describe('run control', () => {
  let database: TestDatabase
  const jobs = () => createJobRepository(database.db)
  const runs = () => createPipelineRunRepository(database.db)
  /** Makes WORKER the live worker, as a running worker process would be. */
  const holdLease = (at = FIXED_NOW) => acquireWorkerLease(database.db, { workerId: WORKER, pid: process.pid }, at)
  /** Claims as the live worker. */
  const claim = (at: number) => {
    holdLease(at)
    return jobs().claimNext(WORKER, at)
  }
  /** Claims as a worker that then dies: it held the lease when it claimed, and its process is gone. */
  const claimAsDeadWorker = (workerId: string, at: number) => {
    acquireWorkerLease(database.db, { workerId, pid: DEAD_PID }, at)
    return jobs().claimNext(workerId, at)
  }
  const errorCode = (action: () => unknown) => {
    try {
      action()
    } catch (error) {
      return error instanceof DbError ? error.code : `unexpected: ${String(error)}`
    }
    return 'no error'
  }

  beforeEach(() => {
    database = createTestDatabase()
    seedDatabase(database.db, FIXED_NOW)
  })

  afterEach(() => {
    database.destroy()
  })

  describe('startRun', () => {
    it('creates a running run with a stored plan and queues only the first job', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      expect(run).toMatchObject({ status: 'running', trigger: 'manual', startedAt: FIXED_NOW, finishedAt: null })
      expect(run.config.plan).toHaveLength(PLAN_LENGTH)
      expect(run.config.strategy_config_ids).toHaveLength(2)
      expect(run.config.defaults).toHaveProperty('pricing')
      const queued = jobs().findByRun(run.id)
      expect(queued).toHaveLength(1)
      expect(queued[0]).toMatchObject({ stage: 'acquire', planIndex: 0, status: 'queued', attempt: 1 })
      expect(queued[0].retailerId).toBe(run.config.plan[0].retailerId)
    })

    it('refuses a second run for the same category while one is in progress', () => {
      startRun(database.db, 'batteries', FIXED_NOW)
      expect(errorCode(() => startRun(database.db, 'batteries', FIXED_NOW))).toBe('run_already_active')
    })

    it('refuses an unknown category and one that is switched off', () => {
      expect(errorCode(() => startRun(database.db, 'no-such', FIXED_NOW))).toBe('not_found')
      const categories = createCategoryRepository(database.db)
      const batteries = categories.findBySlug('batteries')
      categories.setActive(batteries?.id ?? 0, false, FIXED_NOW)
      expect(errorCode(() => startRun(database.db, 'batteries', FIXED_NOW))).toBe('nothing_to_run')
    })

    it('refuses to start when no retailer is active', () => {
      database.sqlite.prepare('update retailers set is_active = 0').run()
      expect(errorCode(() => startRun(database.db, 'batteries', FIXED_NOW))).toBe('nothing_to_run')
      expect(runs().findRecentByCategory(1, 10)).toHaveLength(0)
    })
  })

  describe('claiming', () => {
    it('hands a job to exactly one claimer and stamps the lock and heartbeat', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const claimed = claim(FIXED_NOW + 5)
      expect(claimed).toMatchObject({
        pipelineRunId: run.id,
        status: 'running',
        lockedBy: WORKER,
        heartbeatAt: FIXED_NOW + 5,
        startedAt: FIXED_NOW + 5,
      })
      expect(claim(FIXED_NOW + 6)).toBeNull()
    })

    it('lets only the lease holder claim', () => {
      startRun(database.db, 'batteries', FIXED_NOW)
      expect(jobs().claimNext(WORKER, FIXED_NOW + 1)).toBeNull()
      holdLease()
      expect(jobs().claimNext('worker-b', FIXED_NOW + 2)).toBeNull()
      expect(jobs().claimNext(WORKER, FIXED_NOW + 3)).not.toBeNull()
    })

    it('stops a worker writing to its job from the moment its lease is taken over', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const id = claim(FIXED_NOW)?.id ?? 0
      const takeover = FIXED_NOW + LEASE_TTL_MS + 1
      acquireWorkerLease(database.db, { workerId: 'worker-b', pid: process.pid }, takeover)
      expect(jobs().heartbeat(id, WORKER, takeover + 1)).toBe(false)
      expect(jobs().setProgress(id, WORKER, 1, 2, takeover + 1)).toBe(false)
      expect(completeJob(database.db, id, WORKER, { status: 'succeeded' }, takeover + 1)).toBeNull()
      expect(releaseJob(database.db, id, WORKER, takeover + 1)).toBe('not_held')
      expect(jobs().claimNext(WORKER, takeover + 1)).toBeNull()
      expect(jobs().findByRun(run.id)).toHaveLength(1)
      expect(jobs().findById(id)).toMatchObject({ status: 'running', lockedBy: WORKER, progressDone: 0 })
    })

    it('skips an acquire job while its retailer is in a block cooldown', () => {
      startRun(database.db, 'batteries', FIXED_NOW)
      database.sqlite.prepare('update retailers set blocked_until = ?').run(FIXED_NOW + 1000)
      expect(claim(FIXED_NOW + 999)).toBeNull()
      expect(claim(FIXED_NOW + 1000)).not.toBeNull()
    })

    it('lets only the holder beat, report progress or finish', () => {
      startRun(database.db, 'batteries', FIXED_NOW)
      const claimed = claim(FIXED_NOW)
      const id = claimed?.id ?? 0
      expect(jobs().heartbeat(id, 'worker-b', FIXED_NOW + 1)).toBe(false)
      expect(jobs().setProgress(id, 'worker-b', 1, 2, FIXED_NOW + 1)).toBe(false)
      expect(completeJob(database.db, id, 'worker-b', { status: 'succeeded' }, FIXED_NOW + 1)).toBeNull()
      expect(jobs().heartbeat(id, WORKER, FIXED_NOW + 2)).toBe(true)
      expect(jobs().setProgress(id, WORKER, 1, 2, FIXED_NOW + 3)).toBe(true)
      expect(jobs().findById(id)).toMatchObject({ progressDone: 1, progressTotal: 2, heartbeatAt: FIXED_NOW + 3 })
    })
  })

  describe('completeJob', () => {
    const finishNext = (status: 'succeeded' | 'partial' | 'failed' | 'blocked' | 'cancelled', at: number) => {
      const claimed = claim(at)
      return completeJob(database.db, claimed?.id ?? 0, WORKER, { status, stats: { ticks: 1 } }, at)
    }

    it('walks the whole plan in order and then marks the run succeeded', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      Array.from({ length: PLAN_LENGTH }, (_, index) => finishNext('succeeded', FIXED_NOW + index + 1))
      const finished = jobs().findByRun(run.id)
      expect(finished.map((job) => job.planIndex)).toEqual(Array.from({ length: PLAN_LENGTH }, (_, index) => index))
      expect(finished.map((job) => job.stage)).toEqual(run.config.plan.map((step) => step.stage))
      expect(finished.every((job) => job.status === 'succeeded' && job.lockedBy === null)).toBe(true)
      expect(runs().findById(run.id)).toMatchObject({ status: 'succeeded', finishedAt: FIXED_NOW + PLAN_LENGTH })
      expect(claim(FIXED_NOW + 99)).toBeNull()
    })

    it('continues after a partial job', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      finishNext('partial', FIXED_NOW + 1)
      expect(jobs().findByRun(run.id).map((job) => job.status)).toEqual(['partial', 'queued'])
    })

    it('fails the run on a failed job and queues nothing more', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const claimed = claim(FIXED_NOW)
      const longDetail = 'x'.repeat(5000)
      completeJob(
        database.db,
        claimed?.id ?? 0,
        WORKER,
        { status: 'failed', errorCode: 'stage_error', errorDetail: longDetail },
        FIXED_NOW + 1,
      )
      const [job, ...rest] = jobs().findByRun(run.id)
      expect(rest).toHaveLength(0)
      expect(job).toMatchObject({ status: 'failed', errorCode: 'stage_error' })
      expect(job.errorDetail).toHaveLength(2000)
      expect(runs().findById(run.id)?.status).toBe('failed')
    })

    it('parks the run for a decision when a job is blocked', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      finishNext('blocked', FIXED_NOW + 1)
      expect(runs().findById(run.id)).toMatchObject({ status: 'awaiting_decision', finishedAt: null })
      expect(errorCode(() => startRun(database.db, 'batteries', FIXED_NOW + 2))).toBe('run_already_active')
    })
  })

  describe('queueReparse', () => {
    const retailer = (slug: string) => createRetailerRepository(database.db).findBySlug(slug)?.id ?? 0
    /** One collected response in a run's archive, as the collect job leaves it. */
    const archiveOne = (runId: number, retailerId: number, url: string) => {
      const snapshot = database.sqlite
        .prepare("insert into snapshots (retailer_id, kind, url, path, content_hash, byte_size, captured_at, capture_mode) values (?, 'listing', ?, 'p', ?, 1, 1, 'api') returning id")
        .get(retailerId, url, `${String(runId).padStart(2, '0')}${'a'.repeat(62)}`) as { id: number }
      const tasks = createFetchTaskRepository(database.db)
      const task = tasks.ensure({ pipelineRunId: runId, retailerId, url, kind: 'listing' })
      tasks.markDone(task.id, { jobId: jobs().findByRun(runId)[0].id, snapshotId: snapshot.id, httpStatus: 200, fetchedAt: FIXED_NOW })
    }
    /** A run whose collect job failed after some responses were archived. */
    const failedRun = () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      archiveOne(run.id, retailer('homedepot'), 'serpapi:home_depot?q=batteries')
      let at = FIXED_NOW
      for (;;) {
        at += 1
        const claimed = claim(at)
        if (claimed === null) break
        const isCollect = claimed.stage === 'acquire' && claimed.retailerId === retailer('homedepot')
        completeJob(database.db, claimed.id, WORKER, isCollect ? { status: 'failed', errorCode: 'job_timeout' } : { status: 'succeeded' }, at)
      }
      return run
    }

    it('adds one parse job for the retailer whose responses are archived, and leaves the run ended as it was', () => {
      const run = failedRun()
      const before = runs().findById(run.id)
      expect(before?.status).toBe('failed')
      const queued = queueReparse(database.db, run.id, FIXED_NOW + 100)
      expect(queued).toMatchObject([{ pipelineRunId: run.id, stage: 'extract', retailerId: retailer('homedepot'), status: 'queued' }])
      expect(run.config.plan[queued[0].planIndex]).toMatchObject({ stage: 'extract', retailerId: retailer('homedepot') })

      const claimed = claim(FIXED_NOW + 101)
      expect(claimed?.id).toBe(queued[0].id)
      completeJob(database.db, queued[0].id, WORKER, { status: 'succeeded' }, FIXED_NOW + 102)
      // The run does not come back to life, and nothing follows the parse job.
      expect(runs().findById(run.id)).toEqual(before)
      expect(jobs().findByRun(run.id).filter((job) => job.status === 'queued')).toEqual([])
      expect(errorCode(() => startRun(database.db, 'batteries', FIXED_NOW + 103))).toBe('no error')
    })

    it('refuses an unknown run, one still in progress, and one that is already being parsed again', () => {
      expect(errorCode(() => queueReparse(database.db, 999, FIXED_NOW))).toBe('not_found')
      const run = failedRun()
      queueReparse(database.db, run.id, FIXED_NOW + 100)
      expect(errorCode(() => queueReparse(database.db, run.id, FIXED_NOW + 101))).toBe('run_already_active')
      const active = startRun(database.db, 'batteries', FIXED_NOW + 200)
      expect(errorCode(() => queueReparse(database.db, active.id, FIXED_NOW + 201))).toBe('run_already_active')
    })

    it('refuses a run with nothing archived from a data API', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      // A price sheet is imported once, by its content: there is nothing to parse again.
      archiveOne(run.id, retailer('lowes'), 'import:lowes/week-1.csv')
      cancelRun(database.db, run.id, FIXED_NOW + 1)
      expect(errorCode(() => queueReparse(database.db, run.id, FIXED_NOW + 2))).toBe('nothing_to_run')
    })
  })

  describe('queueRematch', () => {
    it('adds the match job of an ended run, and leaves the run ended as it was', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      cancelRun(database.db, run.id, FIXED_NOW + 1)
      const before = runs().findById(run.id)

      const queued = queueRematch(database.db, run.id, FIXED_NOW + 100)

      expect(queued.map((job) => [job.stage, job.retailerId, job.status])).toEqual([['match', null, 'queued']])
      expect(run.config.plan[queued[0].planIndex]).toMatchObject({ stage: 'match', retailerId: null })
      expect(claim(FIXED_NOW + 101)?.id).toBe(queued[0].id)
      completeJob(database.db, queued[0].id, WORKER, { status: 'succeeded' }, FIXED_NOW + 110)
      // The run does not come back to life, and nothing follows the match job.
      expect(runs().findById(run.id)).toEqual(before)
      expect(jobs().findByRun(run.id).filter((job) => job.status === 'queued')).toEqual([])
    })

    it('refuses an unknown run, one in progress, one already being matched again, and one with no match step', () => {
      expect(errorCode(() => queueRematch(database.db, 999, FIXED_NOW))).toBe('not_found')
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      expect(errorCode(() => queueRematch(database.db, run.id, FIXED_NOW + 1))).toBe('run_already_active')
      cancelRun(database.db, run.id, FIXED_NOW + 2)
      const config = JSON.stringify({ ...run.config, plan: run.config.plan.filter((step) => step.stage !== 'match') })
      const original = JSON.stringify(run.config)
      database.sqlite.prepare('update pipeline_runs set config_snapshot = ? where id = ?').run(config, run.id)
      expect(errorCode(() => queueRematch(database.db, run.id, FIXED_NOW + 3))).toBe('nothing_to_run')
      database.sqlite.prepare('update pipeline_runs set config_snapshot = ? where id = ?').run(original, run.id)
      queueRematch(database.db, run.id, FIXED_NOW + 4)
      expect(errorCode(() => queueRematch(database.db, run.id, FIXED_NOW + 5))).toBe('run_already_active')
    })
  })

  describe('queueRecompare', () => {
    it('adds the cost, compare and recommend jobs of an ended run, in that order, and leaves the run ended as it was', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      cancelRun(database.db, run.id, FIXED_NOW + 1)
      const before = runs().findById(run.id)

      const queued = queueRecompare(database.db, run.id, FIXED_NOW + 100)

      expect(queued.map((job) => [job.stage, job.retailerId, job.status])).toEqual([
        ['simulate_costs', null, 'queued'],
        ['compare', null, 'queued'],
        ['recommend', null, 'queued'],
      ])
      queued.forEach((job) => expect(run.config.plan[job.planIndex]).toMatchObject({ stage: job.stage, retailerId: null }))
      // They are worked in the order they were queued: the comparison needs the costs, the recommendations need both.
      for (const [index, job] of queued.entries()) {
        expect(claim(FIXED_NOW + 101 + index)?.id).toBe(job.id)
        completeJob(database.db, job.id, WORKER, { status: 'succeeded' }, FIXED_NOW + 110 + index)
      }
      // The run does not come back to life, and nothing follows the last job.
      expect(runs().findById(run.id)).toEqual(before)
      expect(jobs().findByRun(run.id).filter((job) => job.status === 'queued')).toEqual([])
    })

    it('refuses an unknown run, one in progress, one already being compared again, and one with no compare step', () => {
      expect(errorCode(() => queueRecompare(database.db, 999, FIXED_NOW))).toBe('not_found')
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      expect(errorCode(() => queueRecompare(database.db, run.id, FIXED_NOW + 1))).toBe('run_already_active')
      cancelRun(database.db, run.id, FIXED_NOW + 2)
      const config = JSON.stringify({ ...run.config, plan: run.config.plan.filter((step) => step.stage !== 'compare') })
      const original = JSON.stringify(run.config)
      database.sqlite.prepare('update pipeline_runs set config_snapshot = ? where id = ?').run(config, run.id)
      expect(errorCode(() => queueRecompare(database.db, run.id, FIXED_NOW + 3))).toBe('nothing_to_run')
      database.sqlite.prepare('update pipeline_runs set config_snapshot = ? where id = ?').run(original, run.id)
      queueRecompare(database.db, run.id, FIXED_NOW + 4)
      expect(errorCode(() => queueRecompare(database.db, run.id, FIXED_NOW + 5))).toBe('run_already_active')
    })
  })

  describe('queueRenormalize', () => {
    const retailer = (slug: string) => createRetailerRepository(database.db).findBySlug(slug)?.id ?? 0

    it('adds one normalize job for each retailer of an ended run, and leaves the run ended as it was', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      cancelRun(database.db, run.id, FIXED_NOW + 1)
      const before = runs().findById(run.id)

      const queued = queueRenormalize(database.db, run.id, FIXED_NOW + 100)

      expect(queued.map((job) => [job.stage, job.retailerId, job.status])).toEqual([
        ['normalize', retailer('lowes'), 'queued'],
        ['normalize', retailer('homedepot'), 'queued'],
      ])
      queued.forEach((job) => expect(run.config.plan[job.planIndex]).toMatchObject({ stage: 'normalize', retailerId: job.retailerId }))
      for (const [index, job] of queued.entries()) {
        expect(claim(FIXED_NOW + 101 + index)?.id).toBe(job.id)
        completeJob(database.db, job.id, WORKER, { status: 'succeeded' }, FIXED_NOW + 110 + index)
      }
      // The run does not come back to life, and nothing follows the normalize jobs.
      expect(runs().findById(run.id)).toEqual(before)
      expect(jobs().findByRun(run.id).filter((job) => job.status === 'queued')).toEqual([])
    })

    it('refuses an unknown run, one still in progress, and one that is already being normalized again', () => {
      expect(errorCode(() => queueRenormalize(database.db, 999, FIXED_NOW))).toBe('not_found')
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      expect(errorCode(() => queueRenormalize(database.db, run.id, FIXED_NOW + 1))).toBe('run_already_active')
      cancelRun(database.db, run.id, FIXED_NOW + 2)
      queueRenormalize(database.db, run.id, FIXED_NOW + 3)
      expect(errorCode(() => queueRenormalize(database.db, run.id, FIXED_NOW + 4))).toBe('run_already_active')
    })

    it('refuses a run whose plan has no normalize step', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      cancelRun(database.db, run.id, FIXED_NOW + 1)
      const config = JSON.stringify({ ...run.config, plan: run.config.plan.filter((step) => step.stage !== 'normalize') })
      database.sqlite.prepare('update pipeline_runs set config_snapshot = ? where id = ?').run(config, run.id)
      expect(errorCode(() => queueRenormalize(database.db, run.id, FIXED_NOW + 2))).toBe('nothing_to_run')
    })
  })

  describe('cancelRun', () => {
    it('ends a run at once when its job is still queued', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const cancelled = cancelRun(database.db, run.id, FIXED_NOW + 1)
      expect(cancelled).toMatchObject({ status: 'cancelled', finishedAt: FIXED_NOW + 1 })
      expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'cancelled', cancelRequested: true })
      expect(claim(FIXED_NOW + 2)).toBeNull()
    })

    it('flags a running job and leaves the run active until the worker ends it', () => {
      holdLease()
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const claimed = claim(FIXED_NOW)
      const id = claimed?.id ?? 0
      expect(cancelRun(database.db, run.id, FIXED_NOW + 1).status).toBe('running')
      expect(jobs().isCancelRequested(id)).toBe(true)
      completeJob(database.db, id, WORKER, { status: 'cancelled' }, FIXED_NOW + 2)
      expect(runs().findById(run.id)).toMatchObject({ status: 'cancelled', finishedAt: FIXED_NOW + 2 })
      expect(jobs().findByRun(run.id)).toHaveLength(1)
    })

    it('ends a running job at once when no worker is running to end it', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const claimed = claimAsDeadWorker('worker-that-died', FIXED_NOW)
      const cancelled = cancelRun(database.db, run.id, FIXED_NOW + 1)
      expect(cancelled).toMatchObject({ status: 'cancelled', finishedAt: FIXED_NOW + 1 })
      expect(jobs().findById(claimed?.id ?? 0)).toMatchObject({ status: 'cancelled', lockedBy: null })
      // The dead worker, were it somehow alive, can no longer write to the job.
      expect(completeJob(database.db, claimed?.id ?? 0, 'worker-that-died', { status: 'succeeded' }, FIXED_NOW + 2)).toBeNull()
      expect(jobs().findByRun(run.id)).toHaveLength(1)
    })

    it('does not wait for a worker whose lease has expired, or for a job held by a previous worker', () => {
      holdLease()
      const first = startRun(database.db, 'batteries', FIXED_NOW)
      claim(FIXED_NOW)
      expect(cancelRun(database.db, first.id, FIXED_NOW + LEASE_TTL_MS + 1).status).toBe('cancelled')

      const second = startRun(database.db, 'batteries', FIXED_NOW + LEASE_TTL_MS + 2)
      claimAsDeadWorker('an-earlier-worker', FIXED_NOW + LEASE_TTL_MS + 3)
      acquireWorkerLease(database.db, { workerId: WORKER, pid: process.pid }, FIXED_NOW + LEASE_TTL_MS + 4)
      expect(cancelRun(database.db, second.id, FIXED_NOW + LEASE_TTL_MS + 5).status).toBe('cancelled')
    })

    it('ends the run on a second cancel when the worker died after the first', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const id = claim(FIXED_NOW)?.id ?? 0
      expect(cancelRun(database.db, run.id, FIXED_NOW + 1).status).toBe('running')
      const workerIsGone = { isProcessAlive: () => false }
      expect(cancelRun(database.db, run.id, FIXED_NOW + 2, workerIsGone)).toMatchObject({
        status: 'cancelled',
        finishedAt: FIXED_NOW + 2,
      })
      expect(jobs().findById(id)).toMatchObject({ status: 'cancelled', lockedBy: null })
    })

    it('cancels the run even when the flagged job finishes its work first', () => {
      holdLease()
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const claimed = claim(FIXED_NOW)
      cancelRun(database.db, run.id, FIXED_NOW + 1)
      completeJob(database.db, claimed?.id ?? 0, WORKER, { status: 'succeeded' }, FIXED_NOW + 2)
      expect(runs().findById(run.id)?.status).toBe('cancelled')
      expect(jobs().findByRun(run.id)).toHaveLength(1)
    })

    it('refuses an unknown run and one that has ended, then allows a new run', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      cancelRun(database.db, run.id, FIXED_NOW + 1)
      expect(errorCode(() => cancelRun(database.db, run.id, FIXED_NOW + 2))).toBe('run_not_active')
      expect(errorCode(() => cancelRun(database.db, 999, FIXED_NOW + 2))).toBe('not_found')
      expect(startRun(database.db, 'batteries', FIXED_NOW + 3).id).not.toBe(run.id)
    })
  })

  describe('recovery and release', () => {
    it('requeues a job left running by a dead worker with one more attempt', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      claimAsDeadWorker('dead-worker', FIXED_NOW)
      jobs().setProgress(jobs().findRunning()[0].id, 'dead-worker', 2, 3, FIXED_NOW)
      expect(recoverOrphanedJobs(database.db, FIXED_NOW + 1)).toEqual({ requeued: 1, failed: 0, cancelled: 0 })
      const [job] = jobs().findByRun(run.id)
      expect(job).toMatchObject({ status: 'queued', attempt: 2, lockedBy: null, heartbeatAt: null })
      expect(job).toMatchObject({ progressDone: 0, progressTotal: null })
      const reclaimed = claim(FIXED_NOW + 2)
      expect(reclaimed).toMatchObject({ id: job.id, startedAt: FIXED_NOW })
    })

    it('fails the job and its run after the last attempt', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      Array.from({ length: MAX_JOB_ATTEMPTS - 1 }, (_, index) => {
        claimAsDeadWorker('dead-worker', FIXED_NOW + index)
        return recoverOrphanedJobs(database.db, FIXED_NOW + index)
      })
      claimAsDeadWorker('dead-worker', FIXED_NOW + 10)
      expect(recoverOrphanedJobs(database.db, FIXED_NOW + 11)).toEqual({ requeued: 0, failed: 1, cancelled: 0 })
      expect(jobs().findByRun(run.id)[0]).toMatchObject({
        status: 'failed',
        errorCode: 'max_attempts',
        attempt: MAX_JOB_ATTEMPTS,
      })
      expect(runs().findById(run.id)).toMatchObject({ status: 'failed', finishedAt: FIXED_NOW + 11 })
    })

    it('does nothing when no job was left running', () => {
      startRun(database.db, 'batteries', FIXED_NOW)
      expect(recoverOrphanedJobs(database.db, FIXED_NOW + 1)).toEqual({ requeued: 0, failed: 0, cancelled: 0 })
    })

    it('releases a held job on shutdown without spending an attempt', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const claimed = claim(FIXED_NOW)
      jobs().setProgress(claimed?.id ?? 0, WORKER, 1, 3, FIXED_NOW)
      expect(releaseJob(database.db, claimed?.id ?? 0, 'worker-b', FIXED_NOW + 1)).toBe('not_held')
      expect(releaseJob(database.db, claimed?.id ?? 0, WORKER, FIXED_NOW + 1)).toBe('released')
      expect(jobs().findByRun(run.id)[0]).toMatchObject({
        status: 'queued',
        attempt: 1,
        lockedBy: null,
        progressDone: 0,
        progressTotal: null,
      })
    })

    it('cancels, not requeues, a job released while its run was being cancelled', () => {
      holdLease()
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const claimed = claim(FIXED_NOW)
      expect(cancelRun(database.db, run.id, FIXED_NOW + 1).status).toBe('running')
      expect(releaseJob(database.db, claimed?.id ?? 0, 'worker-b', FIXED_NOW + 2)).toBe('not_held')
      expect(releaseJob(database.db, claimed?.id ?? 0, WORKER, FIXED_NOW + 2)).toBe('cancelled')
      expect(jobs().findByRun(run.id).map((job) => job.status)).toEqual(['cancelled'])
      expect(runs().findById(run.id)).toMatchObject({ status: 'cancelled', finishedAt: FIXED_NOW + 2 })
    })

    it('cancels an orphan whose run was being cancelled, even on its last attempt', () => {
      holdLease()
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const claimed = claim(FIXED_NOW)
      database.sqlite.prepare('update jobs set attempt = ?').run(MAX_JOB_ATTEMPTS)
      cancelRun(database.db, run.id, FIXED_NOW + 1)
      expect(recoverOrphanedJobs(database.db, FIXED_NOW + 2)).toEqual({ requeued: 0, failed: 0, cancelled: 1 })
      expect(jobs().findById(claimed?.id ?? 0)).toMatchObject({ status: 'cancelled', errorCode: null })
      expect(runs().findById(run.id)?.status).toBe('cancelled')
    })

    it('recovers a job whose stored parameters cannot be read', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      database.sqlite.prepare("update jobs set params = 'not json', status = 'running', locked_by = 'dead'").run()
      expect(recoverOrphanedJobs(database.db, FIXED_NOW + 1)).toEqual({ requeued: 1, failed: 0, cancelled: 0 })
      expect(errorCode(() => jobs().findByRun(run.id))).toBe('invalid_json_column')
    })

    it('requeues a job its own worker still holds after a failed turn, at the cost of an attempt', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const id = claim(FIXED_NOW)?.id ?? 0
      expect(recoverHeldJobs(database.db, 'worker-b', FIXED_NOW + 1)).toEqual({ requeued: 0, failed: 0, cancelled: 0 })
      expect(recoverHeldJobs(database.db, WORKER, FIXED_NOW + 1)).toEqual({ requeued: 1, failed: 0, cancelled: 0 })
      expect(jobs().findById(id)).toMatchObject({ status: 'queued', attempt: 2, lockedBy: null })

      // A job that keeps coming back this way ends failed instead of running forever.
      claim(FIXED_NOW + 2)
      recoverHeldJobs(database.db, WORKER, FIXED_NOW + 3)
      claim(FIXED_NOW + 4)
      expect(recoverHeldJobs(database.db, WORKER, FIXED_NOW + 5)).toEqual({ requeued: 0, failed: 1, cancelled: 0 })
      expect(jobs().findById(id)).toMatchObject({ status: 'failed', errorCode: 'max_attempts' })
      expect(runs().findById(run.id)?.status).toBe('failed')
    })

    it('lets a worker that has lost the lease change nothing', () => {
      startRun(database.db, 'batteries', FIXED_NOW)
      const id = claim(FIXED_NOW)?.id ?? 0
      acquireWorkerLease(database.db, { workerId: 'worker-b', pid: process.pid }, FIXED_NOW + LEASE_TTL_MS + 1)
      const later = FIXED_NOW + LEASE_TTL_MS + 2
      expect(recoverHeldJobs(database.db, WORKER, later)).toEqual({ requeued: 0, failed: 0, cancelled: 0 })
      expect(failHeldJobs(database.db, WORKER, 'complete_failed', 'x', later)).toBe(0)
      expect(jobs().findById(id)).toMatchObject({ status: 'running', lockedBy: WORKER, attempt: 1 })
    })

    it("fails the jobs one worker holds, and their runs, and no one else's", () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const claimed = claim(FIXED_NOW)
      expect(failHeldJobs(database.db, 'worker-b', 'invalid_params', 'unreadable', FIXED_NOW + 1)).toBe(0)
      expect(failHeldJobs(database.db, WORKER, 'invalid_params', 'unreadable', FIXED_NOW + 2)).toBe(1)
      expect(jobs().findById(claimed?.id ?? 0)).toMatchObject({ status: 'failed', errorCode: 'invalid_params' })
      expect(runs().findById(run.id)).toMatchObject({ status: 'failed', finishedAt: FIXED_NOW + 2 })
    })
  })

  describe('run history', () => {
    it('lists runs most recent first and finds the active one', () => {
      const first = startRun(database.db, 'batteries', FIXED_NOW)
      cancelRun(database.db, first.id, FIXED_NOW + 1)
      const second = startRun(database.db, 'batteries', FIXED_NOW + 2)
      expect(runs().findRecentByCategory(first.categoryId, 10).map((run) => run.id)).toEqual([second.id, first.id])
      expect(runs().findRecentByCategory(first.categoryId, 1)).toHaveLength(1)
      expect(runs().findActiveByCategory(first.categoryId)?.id).toBe(second.id)
      expect(runs().findById(999)).toBeNull()
    })

    it('refuses stored run configuration that does not match its schema', () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      database.sqlite.prepare('update pipeline_runs set config_snapshot = ? where id = ?').run('{"plan":[]}', run.id)
      expect(errorCode(() => runs().findById(run.id))).toBe('invalid_json_column')
    })
  })

  describe('categories', () => {
    it('switches a category off and on and changes its priority', () => {
      const categories = createCategoryRepository(database.db)
      const aa = categories.findBySlug('batteries-aa')
      const id = aa?.id ?? 0
      expect(categories.setActive(id, false, FIXED_NOW + 1)).toMatchObject({ isActive: false, updatedAt: FIXED_NOW + 1 })
      expect(categories.setActive(id, true, FIXED_NOW + 2).isActive).toBe(true)
      expect(categories.setPriority(id, 7, FIXED_NOW + 3)).toMatchObject({ priority: 7, updatedAt: FIXED_NOW + 3 })
    })

    it('refuses a bad priority and an unknown category', () => {
      const categories = createCategoryRepository(database.db)
      const id = categories.findBySlug('batteries-aa')?.id ?? 0
      expect(errorCode(() => categories.setPriority(id, -1, FIXED_NOW))).toBe('invalid_input')
      expect(errorCode(() => categories.setPriority(id, 1.5, FIXED_NOW))).toBe('invalid_input')
      expect(errorCode(() => categories.setPriority(id, 1000, FIXED_NOW))).toBe('invalid_input')
      expect(errorCode(() => categories.setPriority(999, 1, FIXED_NOW))).toBe('not_found')
      expect(errorCode(() => categories.setActive(999, true, FIXED_NOW))).toBe('not_found')
    })
  })
})
