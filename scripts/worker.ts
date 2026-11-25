import { DEFAULTS } from '@/config/defaults'
import { assertMigrationsCurrent } from '@/db/migrations'
import { createLogger } from '@/lib/logger'
import { createStageHandlers } from '@/pipeline/stages/handlers'
import { runWorker } from '@/pipeline/worker'
import { runScript, shutdownSignal } from './run-script'

/** The long-lived worker: runs queued pipeline jobs until it is stopped (Ctrl-C). */
void runScript('worker', async (handle, env) => {
  assertMigrationsCurrent(handle.sqlite)
  const log = createLogger((line) => process.stdout.write(line))
  const summary = await runWorker({
    db: handle.db,
    handlers: createStageHandlers({ db: handle.db, env, log }),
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
