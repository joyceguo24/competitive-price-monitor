import { assertMigrationsCurrent } from '@/db/migrations'
import { queueReparse } from '@/db/run-control'
import { readRunId, workAddedJobs } from './added-jobs'
import { runScript } from './run-script'

/**
 * Parses an ended run's archived responses again, then exits. Nothing is
 * called: parsing reads the archive under `data/raw/`, and this command works
 * only the parse jobs it queued, never anything else that is waiting. Use it
 * for a run whose collection failed part-way, so the prices it did collect
 * are not lost, or after a parser fix. Parsing an older run again never
 * overwrites newer values.
 *
 *   npm run pipeline:reparse -- 2
 */
void runScript('pipeline:reparse', async (handle, env) => {
  assertMigrationsCurrent(handle.sqlite)
  const runId = readRunId(process.argv[2], 'npm run pipeline:reparse -- 2')
  const queued = queueReparse(handle.db, runId, Date.now())
  return `run ${runId} parsed again: ${await workAddedJobs(handle, env, queued, 'parse')}`
})
