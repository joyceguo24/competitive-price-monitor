import { z } from 'zod'
import { assertMigrationsCurrent } from '@/db/migrations'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { startRun } from '@/db/run-control'
import { drainQueue } from './drain-queue'
import { runScript } from './run-script'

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
  const slug = categorySlugSchema.parse(process.argv[2] ?? DEFAULT_CATEGORY)
  const run = startRun(handle.db, slug, Date.now(), 'scheduled')
  if ((await drainQueue(handle, env)) === 'left_to_worker') return `run ${run.id} queued for the running worker`
  const status = createPipelineRunRepository(handle.db).findById(run.id)?.status ?? 'unknown'
  if (status !== 'succeeded') process.exitCode = 1
  return `run ${run.id} ended ${status}`
})
