import { type ChildProcess, spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '@/db/connection'
import { applyMigrations } from '@/db/migrations'
import { createJobRepository } from '@/db/repositories/jobs'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { startRun } from '@/db/run-control'
import { seedDatabase } from '@/db/seed'
import { findLiveWorker, findWorkerLease } from '@/db/worker-lease'

/**
 * The P0.2 exit gate, with real processes: kill the worker in the middle of a
 * job, start it again, and the run still finishes. Also: of several workers
 * started together only one works, and another takes over when it stops.
 */

const WAIT_MS = 30_000
const TEST_TIMEOUT_MS = 90_000
const CONTENDERS = 4
const PLAN_LENGTH = 10
const WORKER = 'scripts/worker.ts'
/** The same worker with its compare stage held up, so a job lasts long enough to be killed in the middle of it. */
const SLOW_WORKER = 'tests/fixtures/slow-worker.ts'
const HELD_STAGE = 'compare'

/** A spawned worker answers from saved responses and has no key: a test can never reach the live data API. */
const OFFLINE = { ACQUIRE_REPLAY_DIR: 'tests/fixtures/replay/homedepot', SERPAPI_KEY: '', ANTHROPIC_API_KEY: '' } as const

describe('worker process', () => {
  let directory: string
  let databasePath: string
  let children: ChildProcess[]
  let output: Map<ChildProcess, string>

  const startWorker = (script: string = WORKER): ChildProcess => {
    const child = spawn(process.execPath, ['--import', 'tsx', script], {
      env: { ...process.env, ...OFFLINE, DATABASE_PATH: databasePath, DATA_DIR: directory },
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (text: string) => output.set(child, (output.get(child) ?? '') + text))
    children = [...children, child]
    return child
  }
  /** How many times a worker has logged an event. */
  const count = (child: ChildProcess, event: string) => (output.get(child) ?? '').split(`"event":"${event}"`).length - 1
  const isAlive = (child: ChildProcess) => child.exitCode === null && child.signalCode === null
  const exited = (child: ChildProcess) =>
    new Promise<number | null>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) resolve(child.exitCode)
      else child.once('exit', (code) => resolve(code))
    })

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'pricing-agent-process-'))
    databasePath = path.join(directory, 'test.db')
    children = []
    output = new Map()
  })

  afterEach(async () => {
    children.forEach((child) => child.kill('SIGKILL'))
    await Promise.all(children.map(exited))
    rmSync(directory, { recursive: true, force: true })
  })

  it(
    'resumes a run after the worker is killed mid-job, and stops cleanly when asked',
    async () => {
      const handle = openDatabase(databasePath)
      try {
        applyMigrations(handle)
        seedDatabase(handle.db, Date.now())
        const jobs = createJobRepository(handle.db)
        const runs = createPipelineRunRepository(handle.db)
        const run = startRun(handle.db, 'batteries', Date.now())

        const first = startWorker(SLOW_WORKER)
        // Every real stage ends within milliseconds here: a kill aimed at one can land in the gap between two jobs.
        // The first worker holds its compare job for many seconds, so the kill lands in the middle of it.
        const isInTheHeldJob = () => jobs.findByRun(run.id).some((job) => job.stage === HELD_STAGE && job.status === 'running')
        await expect.poll(isInTheHeldJob, { timeout: WAIT_MS, interval: 20 }).toBe(true)
        first.kill('SIGKILL')
        await exited(first)

        // The dead worker left its job marked running and its lease behind.
        expect(jobs.findRunning()).toHaveLength(1)
        expect(findWorkerLease(handle.db)?.pid).toBe(first.pid)
        expect(findLiveWorker(handle.db, Date.now())).toBeNull()
        const interrupted = jobs.findRunning()[0]
        expect(jobs.findById(interrupted.id)?.stage).toBe(HELD_STAGE)

        const second = startWorker()
        await expect.poll(() => runs.findById(run.id)?.status, { timeout: WAIT_MS }).toBe('succeeded')
        const finished = jobs.findByRun(run.id)
        expect(finished).toHaveLength(PLAN_LENGTH)
        expect(finished.every((job) => job.status === 'succeeded')).toBe(true)
        expect(finished.find((job) => job.id === interrupted.id)?.attempt).toBe(interrupted.attempt + 1)
        expect(findLiveWorker(handle.db, Date.now())?.pid).toBe(second.pid)

        second.kill('SIGTERM')
        expect(await exited(second)).toBe(0)
        expect(findWorkerLease(handle.db)).toBeNull()
      } finally {
        handle.close()
      }
    },
    TEST_TIMEOUT_MS,
  )

  it(
    'exits with an error when its work fails, even if something it started is still running',
    async () => {
      const child = spawn(process.execPath, ['--import', 'tsx', 'tests/fixtures/failing-script.ts'], {
        env: { ...process.env, ...OFFLINE, DATABASE_PATH: databasePath, DATA_DIR: directory },
        stdio: 'ignore',
      })
      children = [...children, child]
      expect(await exited(child)).toBe(1)
    },
    TEST_TIMEOUT_MS,
  )

  it(
    'lets one of several workers started together work, and another take over when it stops',
    async () => {
      const handle = openDatabase(databasePath)
      try {
        applyMigrations(handle)
        seedDatabase(handle.db, Date.now())
        const runs = createPipelineRunRepository(handle.db)
        const contenders = Array.from({ length: CONTENDERS }, () => startWorker())
        const started = () => contenders.filter((child) => count(child, 'worker_started') > 0)
        const standingBy = () => contenders.filter((child) => count(child, 'worker_standby') > 0)

        // One takes the lease; every other one stands by, still running.
        await expect.poll(() => standingBy().length, { timeout: WAIT_MS }).toBe(CONTENDERS - 1)
        await expect.poll(() => started().length, { timeout: WAIT_MS }).toBe(1)
        const [winner] = started()
        expect(contenders.every(isAlive)).toBe(true)
        expect(findLiveWorker(handle.db, Date.now())?.pid).toBe(winner.pid)

        // Only the winner touches the run.
        const first = startRun(handle.db, 'batteries', Date.now())
        await expect.poll(() => runs.findById(first.id)?.status, { timeout: WAIT_MS }).toBe('succeeded')
        expect(contenders.map((child) => count(child, 'job_claimed'))).toEqual(
          contenders.map((child) => (child === winner ? PLAN_LENGTH : 0)),
        )

        // When the winner stops, exactly one of the others takes over and works the next run.
        winner.kill('SIGTERM')
        expect(await exited(winner)).toBe(0)
        await expect.poll(() => started().length, { timeout: WAIT_MS }).toBe(2)
        const second = startRun(handle.db, 'batteries', Date.now())
        await expect.poll(() => runs.findById(second.id)?.status, { timeout: WAIT_MS }).toBe('succeeded')
        const claims = contenders.filter((child) => child !== winner).map((child) => count(child, 'job_claimed'))
        expect(claims.filter((claimed) => claimed === PLAN_LENGTH)).toHaveLength(1)
        expect(claims.filter((claimed) => claimed === 0)).toHaveLength(CONTENDERS - 2)
      } finally {
        handle.close()
      }
    },
    TEST_TIMEOUT_MS,
  )
})
