import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createJobRepository } from '@/db/repositories/jobs'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { cancelRun, recoverOrphanedJobs, startRun } from '@/db/run-control'
import { seedDatabase } from '@/db/seed'
import { acquireWorkerLease, findLiveWorker, findWorkerLease } from '@/db/worker-lease'
import { createLogger, describeError } from '@/lib/logger'
import { createNoopHandlers } from '@/pipeline/noop-stage'
import type { StageHandler, StageHandlers } from '@/pipeline/stage'
import { runWorker, type WorkerOptions } from '@/pipeline/worker'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const PLAN_LENGTH = 10
const FAST_BEAT_MS = 10
const instant = createNoopHandlers({ ticks: 2, tickMs: 0, sleep: async () => undefined })
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const DEAD_PID = 2 ** 22 + 12345
/** A stage stuck in a call that only an abort ends, as a network request given `signal` would be. */
const hung: StageHandler = (context) =>
  new Promise((_resolve, reject) => {
    context.signal.addEventListener('abort', () => reject(context.signal.reason), { once: true })
  })
/** A stage that ignores every request to stop. */
const deaf: StageHandler = () => new Promise(() => undefined)

describe('worker', () => {
  let database: TestDatabase
  let lines: string[]
  let clock: number

  const jobs = () => createJobRepository(database.db)
  const runs = () => createPipelineRunRepository(database.db)
  const events = () => lines.map((line) => JSON.parse(line) as { event: string; level: string })
  const logged = (event: string) => events().some((entry) => entry.event === event)
  const withStage = (stage: keyof StageHandlers, handler: StageHandler): StageHandlers => ({ ...instant, [stage]: handler })
  const work = (overrides: Partial<WorkerOptions> = {}) =>
    runWorker({
      db: database.db,
      handlers: instant,
      mode: 'drain',
      signal: new AbortController().signal,
      pollIntervalMs: 5,
      heartbeatIntervalMs: 10_000,
      jobTimeoutMs: 60_000,
      stageExitGraceMs: 30,
      log: createLogger((line) => lines.push(line), () => clock),
      now: () => (clock += 1),
      ...overrides,
    })

  beforeEach(() => {
    database = createTestDatabase()
    seedDatabase(database.db, FIXED_NOW)
    lines = []
    clock = FIXED_NOW
  })

  afterEach(() => {
    database.destroy()
  })

  it('drives a run through every job and gives up its lease', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const summary = await work()
    expect(summary).toEqual({ jobsRun: PLAN_LENGTH, requeued: 0, failedOnRecovery: 0, cancelledOnRecovery: 0 })
    const finished = jobs().findByRun(run.id)
    expect(finished.map((job) => job.status)).toEqual(Array.from({ length: PLAN_LENGTH }, () => 'succeeded'))
    expect(finished.every((job) => job.progressDone === 2 && job.progressTotal === 2)).toBe(true)
    expect(runs().findById(run.id)?.status).toBe('succeeded')
    expect(findWorkerLease(database.db)).toBeNull()
    expect(logged('worker_stopped')).toBe(true)
  })

  it('takes only the jobs it was told to, and leaves a queued collect job untouched', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const [collect] = jobs().findByRun(run.id)
    const wanted = jobs().enqueue({ pipelineRunId: run.id, stage: 'extract', retailerId: null, planIndex: 1 }, FIXED_NOW)
    let collectCalls = 0
    const handlers = withStage('acquire', async () => {
      collectCalls += 1
      return { status: 'succeeded' }
    })
    const summary = await work({ handlers, onlyJobIds: [wanted.id] })
    expect(summary.jobsRun).toBe(1)
    expect(collectCalls).toBe(0)
    expect(jobs().findById(collect.id)?.status).toBe('queued')
    expect(jobs().findById(wanted.id)?.status).toBe('succeeded')
    // Told to take nothing, it takes nothing.
    expect((await work({ handlers, onlyJobIds: [] })).jobsRun).toBe(0)
    expect(collectCalls).toBe(0)
  })

  it('ends the job and the run cancelled when a cancel arrives between tasks', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const cancelling = createNoopHandlers({
      ticks: 3,
      tickMs: 0,
      sleep: async () => {
        if (runs().findById(run.id)?.status === 'running') cancelRun(database.db, run.id, clock)
      },
    })
    const summary = await work({ handlers: cancelling })
    expect(summary.jobsRun).toBe(1)
    expect(jobs().findByRun(run.id).map((job) => job.status)).toEqual(['cancelled'])
    expect(runs().findById(run.id)?.status).toBe('cancelled')
  })

  it('cancels at once a queued job that carries a cancel request', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    database.sqlite.prepare('update jobs set cancel_requested = 1').run()
    await work()
    expect(jobs().findByRun(run.id).map((job) => job.status)).toEqual(['cancelled'])
    expect(runs().findById(run.id)?.status).toBe('cancelled')
  })

  it('cancels a stage that is stuck, without waiting for it to return', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const running = work({ handlers: withStage('acquire', hung), heartbeatIntervalMs: FAST_BEAT_MS })
    await expect.poll(() => jobs().findByRun(run.id)[0].status).toBe('running')
    expect(cancelRun(database.db, run.id, clock).status).toBe('running')
    await running
    expect(jobs().findByRun(run.id).map((job) => job.status)).toEqual(['cancelled'])
    expect(runs().findById(run.id)?.status).toBe('cancelled')
  })

  it('stops and fails a job that runs past the time limit', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    await work({ handlers: withStage('acquire', hung), jobTimeoutMs: 20 })
    expect(jobs().findByRun(run.id)).toHaveLength(1)
    expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'failed', errorCode: 'job_timeout' })
    expect(runs().findById(run.id)?.status).toBe('failed')
  })

  it('abandons a stuck stage on shutdown and hands its job back', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const controller = new AbortController()
    const running = work({
      handlers: withStage('acquire', hung),
      heartbeatIntervalMs: FAST_BEAT_MS,
      signal: controller.signal,
      mode: 'loop',
    })
    await expect.poll(() => jobs().findByRun(run.id)[0].status).toBe('running')
    controller.abort()
    await running
    expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'queued', attempt: 1, lockedBy: null })
    expect(runs().findById(run.id)?.status).toBe('running')
  })

  it('ends the worker when a stage ignores the request to stop, after settling its job', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const running = work({ handlers: withStage('acquire', deaf), jobTimeoutMs: 20, mode: 'loop' })
    await expect(running).rejects.toMatchObject({ name: 'StageUnresponsiveError' })
    expect(jobs().findByRun(run.id)).toHaveLength(1)
    expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'failed', errorCode: 'job_timeout' })
    expect(runs().findById(run.id)?.status).toBe('failed')
    expect(findWorkerLease(database.db)).toBeNull()
  })

  it('fails the job once, without running it again, when the run cannot be moved on', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const controller = new AbortController()
    let timesRun = 0
    const handlers = withStage('acquire', async () => {
      timesRun += 1
      database.sqlite.prepare("update pipeline_runs set config_snapshot = 'not json'").run()
      return { status: 'succeeded' }
    })
    const running = work({ handlers, mode: 'loop', signal: controller.signal })
    const runStatus = () => database.sqlite.prepare('select status from pipeline_runs where id = ?').pluck().get(run.id)
    await expect.poll(runStatus).toBe('failed')
    await pause(40)
    controller.abort()
    await running
    expect(timesRun).toBe(1)
    expect(jobs().findByRun(run.id)).toHaveLength(1)
    expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'failed', errorCode: 'complete_failed', attempt: 1 })
    expect(logged('job_complete_failed')).toBe(true)
  })

  it('never starts a job again beside a stage that is still stopping, even when settling it failed', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const controller = new AbortController()
    const seen = { starts: 0, live: 0, mostLive: 0 }
    const handlers = withStage('acquire', async (context) => {
      seen.starts += 1
      seen.live += 1
      seen.mostLive = Math.max(seen.mostLive, seen.live)
      try {
        if (seen.starts > 1) return { status: 'failed', errorCode: 'stop_here' }
        // Nothing about the job can be stored at the moment it is told to stop, and it is slow to stop.
        database.sqlite.exec('alter table jobs rename to jobs_away')
        await new Promise((resolve) => context.signal.addEventListener('abort', resolve, { once: true }))
        await pause(1)
        database.sqlite.exec('alter table jobs_away rename to jobs')
        await pause(60)
        return { status: 'succeeded' }
      } finally {
        seen.live -= 1
      }
    })
    const running = work({ handlers, mode: 'loop', signal: controller.signal, jobTimeoutMs: 20, stageExitGraceMs: 2_000 })
    await expect.poll(() => runs().findById(run.id)?.status, { timeout: 5000 }).toBe('failed')
    controller.abort()
    await running
    expect(logged('worker_turn_failed')).toBe(true)
    expect(seen).toEqual({ starts: 2, live: 0, mostLive: 1 })
    expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'failed', errorCode: 'stop_here', attempt: 2 })
  })

  it('finishes a job whose outcome could not be stored at the first try', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const handlers = withStage('acquire', async () => {
      // The table is away for the first attempt to store the outcome only.
      database.sqlite.exec('alter table jobs rename to jobs_away')
      return { status: 'failed', errorCode: 'stop_here' }
    })
    const restoring = createLogger((line) => {
      lines.push(line)
      if (line.includes('job_complete_retry')) database.sqlite.exec('alter table jobs_away rename to jobs')
    }, () => clock)
    await work({ handlers, log: restoring })
    expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'failed', errorCode: 'stop_here' })
    expect(logged('job_complete_failed')).toBe(false)
  })

  it('does not fail a job because a check on it hit a database error', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const handlers = withStage('acquire', async (context) => {
      database.sqlite.exec('alter table jobs rename to jobs_away')
      try {
        context.checkpoint()
        context.reportProgress(1, 2)
      } finally {
        database.sqlite.exec('alter table jobs_away rename to jobs')
      }
      return { status: 'failed', errorCode: 'stop_here' }
    })
    await work({ handlers })
    expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'failed', errorCode: 'stop_here' })
    expect(logged('job_cancel_check_failed')).toBe(true)
    expect(logged('job_progress_failed')).toBe(true)
    expect(logged('job_stage_error')).toBe(false)
  })

  it('hands the job back on shutdown, and the next worker resumes the run', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const controller = new AbortController()
    const stopping = createNoopHandlers({ ticks: 3, tickMs: 0, sleep: async () => controller.abort() })
    const first = await work({ handlers: stopping, signal: controller.signal, mode: 'loop' })
    expect(first.jobsRun).toBe(1)
    expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'queued', attempt: 1, lockedBy: null, progressDone: 0 })
    expect(runs().findById(run.id)?.status).toBe('running')
    expect(findWorkerLease(database.db)).toBeNull()

    const second = await work()
    expect(second.jobsRun).toBe(PLAN_LENGTH)
    expect(runs().findById(run.id)?.status).toBe('succeeded')
  })

  it('recovers a job a dead worker left running and finishes the run', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    acquireWorkerLease(database.db, { workerId: 'worker-that-died', pid: DEAD_PID }, FIXED_NOW)
    jobs().claimNext('worker-that-died', FIXED_NOW)
    const summary = await work()
    expect(summary).toEqual({ jobsRun: PLAN_LENGTH, requeued: 1, failedOnRecovery: 0, cancelledOnRecovery: 0 })
    expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'succeeded', attempt: 2 })
    expect(runs().findById(run.id)?.status).toBe('succeeded')
  })

  it('fails the job and the run when a stage throws', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const handlers = withStage('acquire', async () => {
      throw new TypeError('the stage broke')
    })
    await work({ handlers })
    expect(jobs().findByRun(run.id)).toHaveLength(1)
    expect(jobs().findByRun(run.id)[0]).toMatchObject({
      status: 'failed',
      errorCode: 'stage_error',
      errorDetail: 'TypeError: the stage broke',
    })
    expect(runs().findById(run.id)?.status).toBe('failed')
    expect(events().some((entry) => entry.event === 'job_stage_error' && entry.level === 'error')).toBe(true)
  })

  it('records the status a stage reports and stops a blocked run for a decision', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const handlers = withStage('acquire', async () => ({ status: 'blocked', errorCode: 'bot_check' }))
    await work({ handlers })
    expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'blocked', errorCode: 'bot_check' })
    expect(runs().findById(run.id)?.status).toBe('awaiting_decision')
  })

  it('fails a job whose outcome cannot be stored, and keeps going', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const handlers = withStage('acquire', async () => ({ status: 'not-a-status' as never }))
    await work({ handlers })
    expect(jobs().findByRun(run.id)).toHaveLength(1)
    expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'failed', errorCode: 'complete_failed' })
    expect(runs().findById(run.id)?.status).toBe('failed')
    expect(logged('job_complete_failed')).toBe(true)
  })

  describe('a job taken back while the stage works', () => {
    it('stops the stage at its next step and writes nothing', async () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const controller = new AbortController()
      const steps: string[] = []
      const handlers = withStage('acquire', async (context) => {
        recoverOrphanedJobs(database.db, clock)
        context.reportProgress(1, 2)
        steps.push('reported')
        controller.abort()
        context.checkpoint()
        steps.push('carried on')
        return { status: 'succeeded' }
      })
      await work({ handlers, signal: controller.signal })
      expect(steps).toEqual(['reported'])
      expect(jobs().findByRun(run.id)).toHaveLength(1)
      expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'queued', attempt: 2, progressDone: 0 })
      expect(logged('job_lost')).toBe(true)
    })

    it('is noticed by the heartbeat even when the stage is stuck', async () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const controller = new AbortController()
      const running = work({
        handlers: withStage('acquire', hung),
        heartbeatIntervalMs: FAST_BEAT_MS,
        signal: controller.signal,
      })
      await expect.poll(() => jobs().findByRun(run.id)[0].status).toBe('running')
      recoverOrphanedJobs(database.db, clock)
      await expect.poll(() => logged('job_lost')).toBe(true)
      controller.abort()
      await running
    })

    it('changes nothing if the stage finishes before noticing', async () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const controller = new AbortController()
      const handlers = withStage('acquire', async () => {
        recoverOrphanedJobs(database.db, clock)
        controller.abort()
        return { status: 'succeeded' }
      })
      await work({ handlers, signal: controller.signal })
      expect(jobs().findByRun(run.id)).toHaveLength(1)
      expect(jobs().findByRun(run.id)[0]).toMatchObject({ status: 'queued', attempt: 2 })
      expect(logged('job_no_longer_held')).toBe(true)
    })
  })

  it('beats while a stage works', async () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const seen: (number | null)[] = []
    const handlers = withStage('acquire', async (context) => {
      await pause(60)
      seen.push(jobs().findById(context.job.id)?.heartbeatAt ?? null)
      return { status: 'failed', errorCode: 'stop_here' }
    })
    await work({ handlers, heartbeatIntervalMs: FAST_BEAT_MS })
    const claimedAt = jobs().findByRun(run.id)[0].startedAt ?? 0
    expect(seen[0]).toBeGreaterThan(claimedAt)
  })

  describe('in loop mode', () => {
    it('waits for work, holds a live lease, and stops when asked', async () => {
      const controller = new AbortController()
      const running = work({ mode: 'loop', signal: controller.signal })
      await pause(30)
      expect(findLiveWorker(database.db, clock)).not.toBeNull()
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      await expect.poll(() => runs().findById(run.id)?.status, { timeout: 5000 }).toBe('succeeded')
      controller.abort()
      expect((await running).jobsRun).toBe(PLAN_LENGTH)
      expect(findWorkerLease(database.db)).toBeNull()
    })

    it('stands by while another worker holds the lease, and takes over when it stops', async () => {
      const first = new AbortController()
      const second = new AbortController()
      const holder = work({ mode: 'loop', signal: first.signal })
      await pause(20)
      const standby = work({ mode: 'loop', signal: second.signal })
      await expect.poll(() => logged('worker_standby')).toBe(true)
      const heldBy = findWorkerLease(database.db)?.workerId
      first.abort()
      await holder
      await expect.poll(() => findWorkerLease(database.db)?.workerId ?? heldBy).not.toBe(heldBy)
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      await expect.poll(() => runs().findById(run.id)?.status, { timeout: 5000 }).toBe('succeeded')
      second.abort()
      expect((await standby).jobsRun).toBe(PLAN_LENGTH)
    })

    it('stops waiting for the lease when asked to stop', async () => {
      const first = new AbortController()
      const second = new AbortController()
      const holder = work({ mode: 'loop', signal: first.signal })
      await pause(20)
      const standby = work({ mode: 'loop', signal: second.signal })
      await expect.poll(() => logged('worker_standby')).toBe(true)
      second.abort()
      expect(await standby).toEqual({ jobsRun: 0, requeued: 0, failedOnRecovery: 0, cancelledOnRecovery: 0 })
      expect(findLiveWorker(database.db, clock)).not.toBeNull()
      first.abort()
      await holder
    })

    it('as a one-shot, refuses to start beside a live worker', async () => {
      const controller = new AbortController()
      const first = work({ mode: 'loop', signal: controller.signal })
      await pause(20)
      await expect(work()).rejects.toMatchObject({ code: 'worker_already_running' })
      expect(findLiveWorker(database.db, clock)).not.toBeNull()
      controller.abort()
      await first
    })

    it('does no more work once another worker has taken over its lease', async () => {
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      const controller = new AbortController()
      const deposedLines: string[] = []
      const deposedEvents = () => deposedLines.map((line) => (JSON.parse(line) as { event: string }).event)
      const deposed = work({
        mode: 'loop',
        signal: controller.signal,
        handlers: withStage('acquire', hung),
        heartbeatIntervalMs: FAST_BEAT_MS,
        log: createLogger((line) => deposedLines.push(line), () => clock),
      })
      await expect.poll(() => jobs().findByRun(run.id)[0].status).toBe('running')

      // A second worker that judges the first one's lease expired, as after a long sleep of the computer.
      const successor = await work({ liveness: { ttlMs: -1 } })
      expect(successor).toEqual({ jobsRun: PLAN_LENGTH, requeued: 1, failedOnRecovery: 0, cancelledOnRecovery: 0 })
      expect(runs().findById(run.id)?.status).toBe('succeeded')

      await expect.poll(() => deposedEvents().includes('worker_lease_lost')).toBe(true)
      await expect.poll(() => deposedEvents().includes('job_lost')).toBe(true)
      controller.abort()
      await deposed
      // The first worker claimed its one job and nothing after losing the lease; nothing ran twice to the end.
      expect(deposedEvents().filter((event) => event === 'job_claimed')).toHaveLength(1)
      expect(deposedEvents()).not.toContain('job_finished')
      const finished = jobs().findByRun(run.id)
      expect(finished.map((job) => job.planIndex)).toEqual(Array.from({ length: PLAN_LENGTH }, (_, index) => index))
      expect(finished.every((job) => job.status === 'succeeded')).toBe(true)
      expect(finished[0].attempt).toBe(2)
    })

    it('cannot claim a queued job while another worker holds its lease, even before it notices', async () => {
      const controller = new AbortController()
      // A slow renewal, so the worker does not find out about the takeover during the test.
      const running = work({ mode: 'loop', signal: controller.signal })
      await pause(20)
      database.sqlite.prepare("update worker_lease set worker_id = 'the-new-worker'").run()
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      await pause(60)
      expect(jobs().findByRun(run.id).map((job) => job.status)).toEqual(['queued'])
      expect(logged('job_claimed')).toBe(false)
      expect(logged('worker_lease_lost')).toBe(false)
      controller.abort()
      expect((await running).jobsRun).toBe(0)
      expect(findWorkerLease(database.db)?.workerId).toBe('the-new-worker')
    })

    it('outlasts a database error while taking the lease', async () => {
      const controller = new AbortController()
      database.sqlite.exec('alter table worker_lease rename to worker_lease_away')
      const running = work({ mode: 'loop', signal: controller.signal })
      await expect.poll(() => logged('worker_session_failed')).toBe(true)
      database.sqlite.exec('alter table worker_lease_away rename to worker_lease')
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      await expect.poll(() => runs().findById(run.id)?.status, { timeout: 5000 }).toBe('succeeded')
      controller.abort()
      expect((await running).jobsRun).toBe(PLAN_LENGTH)
    })

    it('returns to standby when its lease is taken, and works again when the lease is free', async () => {
      const controller = new AbortController()
      const running = work({ mode: 'loop', signal: controller.signal, heartbeatIntervalMs: FAST_BEAT_MS })
      await pause(20)
      database.sqlite.prepare("update worker_lease set worker_id = 'the-new-worker'").run()
      await expect.poll(() => logged('worker_lease_lost')).toBe(true)
      await expect.poll(() => logged('worker_standby')).toBe(true)
      // The lease it lost is left alone.
      expect(findWorkerLease(database.db)?.workerId).toBe('the-new-worker')

      database.sqlite.prepare('delete from worker_lease').run()
      const run = startRun(database.db, 'batteries', FIXED_NOW)
      await expect.poll(() => runs().findById(run.id)?.status, { timeout: 5000 }).toBe('succeeded')
      controller.abort()
      expect((await running).jobsRun).toBe(PLAN_LENGTH)
    })

    it('fails a job it cannot read, survives the error, and works the next run', async () => {
      const broken = startRun(database.db, 'batteries', FIXED_NOW)
      database.sqlite.prepare("update jobs set params = 'not json'").run()
      const controller = new AbortController()
      const running = work({ mode: 'loop', signal: controller.signal })
      await expect.poll(() => runs().findById(broken.id)?.status, { timeout: 5000 }).toBe('failed')
      expect(logged('worker_turn_failed')).toBe(true)
      const job = database.sqlite.prepare('select status, error_code from jobs').get()
      expect(job).toEqual({ status: 'failed', error_code: 'invalid_params' })

      database.sqlite.prepare('delete from jobs').run()
      const next = startRun(database.db, 'batteries', FIXED_NOW)
      await expect.poll(() => runs().findById(next.id)?.status, { timeout: 5000 }).toBe('succeeded')
      controller.abort()
      await running
    })
  })

  it('ends a drain with the error when a turn fails', async () => {
    startRun(database.db, 'batteries', FIXED_NOW)
    database.sqlite.prepare("update jobs set params = 'not json'").run()
    await expect(work()).rejects.toMatchObject({ code: 'invalid_json_column' })
    expect(findWorkerLease(database.db)).toBeNull()
  })

  describe('logger', () => {
    it('writes one JSON line per event with its level and fields', () => {
      const log = createLogger((line) => lines.push(line), () => 0)
      log.info('a', { n: 1 })
      log.warn('b')
      log.error('c', { ok: false })
      expect(lines.map((line) => JSON.parse(line))).toEqual([
        { time: '1970-01-01T00:00:00.000Z', level: 'info', event: 'a', n: 1 },
        { time: '1970-01-01T00:00:00.000Z', level: 'warn', event: 'b' },
        { time: '1970-01-01T00:00:00.000Z', level: 'error', event: 'c', ok: false },
      ])
      expect(lines.every((line) => line.endsWith('\n'))).toBe(true)
    })

    it('never lets a field replace the time, level or event', () => {
      const log = createLogger((line) => lines.push(line), () => 0)
      log.info('real', { level: 'fake', event: 'fake', time: 'fake' })
      expect(JSON.parse(lines[0])).toEqual({ time: '1970-01-01T00:00:00.000Z', level: 'info', event: 'real' })
    })

    it('describes errors and non-errors without throwing', () => {
      expect(describeError(new RangeError('too big'))).toBe('RangeError: too big')
      expect(describeError('a string')).toBe('Unknown error')
    })
  })
})
