import { DEFAULTS } from '@/config/defaults'
import { assertMigrationsCurrent } from '@/db/migrations'
import { createLogger } from '@/lib/logger'
import { createNoopHandlers } from '@/pipeline/noop-stage'
import { runWorker } from '@/pipeline/worker'
import { runScript, shutdownSignal } from './run-script'

/** The long-lived worker: runs queued pipeline jobs until it is stopped (Ctrl-C). */
void runScript('worker', async (handle) => {
  assertMigrationsCurrent(handle.sqlite)
  const summary = await runWorker({
    db: handle.db,
    handlers: createNoopHandlers(DEFAULTS.worker.noopStage),
    mode: 'loop',
    signal: shutdownSignal(),
    pollIntervalMs: DEFAULTS.worker.pollIntervalMs,
    heartbeatIntervalMs: DEFAULTS.worker.heartbeatIntervalMs,
    jobTimeoutMs: DEFAULTS.worker.jobTimeoutMs,
    stageExitGraceMs: DEFAULTS.worker.stageExitGraceMs,
    log: createLogger((line) => process.stdout.write(line)),
  })
  return `stopped after ${summary.jobsRun} job(s)`
})
