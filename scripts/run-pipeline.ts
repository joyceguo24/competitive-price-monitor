import { z } from 'zod'
import { DEFAULTS } from '@/config/defaults'
import { DbError } from '@/db/errors'
import { assertMigrationsCurrent } from '@/db/migrations'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { startRun } from '@/db/run-control'
import { createLogger } from '@/lib/logger'
import { createStageHandlers } from '@/pipeline/stages/handlers'
import { runWorker } from '@/pipeline/worker'
import { runScript, shutdownSignal } from './run-script'

const DEFAULT_CATEGORY = 'batteries'
const categorySlugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)

/**
 * One-shot: start a pipeline run for a category and work it to the end, then
 * exit. A scheduler can call this (Phase 2). If the long-lived worker is
 * already running, the run is queued for it instead. Otherwise this command
 * works through everything that is queued, not only its own run.
 *
 *   npm run pipeline:run -- batteries
 */
void runScript('pipeline:run', async (handle, env) => {
  assertMigrationsCurrent(handle.sqlite)
  const log = createLogger((line) => process.stderr.write(line))
  const slug = categorySlugSchema.parse(process.argv[2] ?? DEFAULT_CATEGORY)
  const run = startRun(handle.db, slug, Date.now(), 'scheduled')
  try {
    await runWorker({
      db: handle.db,
      handlers: createStageHandlers({ db: handle.db, env, log }),
      mode: 'drain',
      signal: shutdownSignal(),
      pollIntervalMs: DEFAULTS.worker.pollIntervalMs,
      heartbeatIntervalMs: DEFAULTS.worker.heartbeatIntervalMs,
      jobTimeoutMs: DEFAULTS.worker.jobTimeoutMs,
      stageExitGraceMs: DEFAULTS.worker.stageExitGraceMs,
      log,
    })
  } catch (error) {
    // The long-lived worker holds the lease: it will work the run we queued.
    if (error instanceof DbError && error.code === 'worker_already_running') {
      return `run ${run.id} queued for the running worker`
    }
    throw error
  }
  const status = createPipelineRunRepository(handle.db).findById(run.id)?.status ?? 'unknown'
  if (status !== 'succeeded') process.exitCode = 1
  return `run ${run.id} ended ${status}`
})
