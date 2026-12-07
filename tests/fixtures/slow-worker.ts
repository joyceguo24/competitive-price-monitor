import { setTimeout as delay } from 'node:timers/promises'
import { DEFAULTS } from '@/config/defaults'
import { assertMigrationsCurrent } from '@/db/migrations'
import { createLogger } from '@/lib/logger'
import type { StageHandlers } from '@/pipeline/stage'
import { createStageHandlers } from '@/pipeline/stages/handlers'
import { runWorker } from '@/pipeline/worker'
import { runScript, shutdownSignal } from '../../scripts/run-script'

/**
 * The worker as `scripts/worker.ts` runs it, with one stage held up before it
 * starts its work. On a small catalog every real stage ends within
 * milliseconds; a test that kills the worker in the middle of a job needs a
 * job that lasts.
 */
const HELD_STAGE = 'compare'
const HOLD_MS = 20_000

void runScript('slow-worker', async (handle, env) => {
  assertMigrationsCurrent(handle.sqlite)
  const log = createLogger((line) => process.stdout.write(line))
  const real = createStageHandlers({ db: handle.db, env, log })
  const handlers: StageHandlers = {
    ...real,
    [HELD_STAGE]: async (context) => {
      await delay(HOLD_MS, undefined, { signal: context.signal })
      return real[HELD_STAGE](context)
    },
  }
  const summary = await runWorker({
    db: handle.db,
    handlers,
    mode: 'loop',
    signal: shutdownSignal(),
    pollIntervalMs: DEFAULTS.worker.pollIntervalMs,
    heartbeatIntervalMs: DEFAULTS.worker.heartbeatIntervalMs,
    jobTimeoutMs: DEFAULTS.worker.jobTimeoutMs,
    stageExitGraceMs: DEFAULTS.worker.stageExitGraceMs,
    log,
  })
  return `stopped after ${summary.jobsRun} job(s)`
})
