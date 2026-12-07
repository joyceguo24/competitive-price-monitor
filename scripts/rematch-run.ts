import { assertMigrationsCurrent } from '@/db/migrations'
import { queueRematch } from '@/db/run-control'
import { readRunId, workAddedJobs } from './added-jobs'
import { runScript } from './run-script'

/**
 * Matches every product again, then exits: our products against each
 * competitor's, from the normalized attributes. Use it after a rule change in
 * `src/core/match/` (and bump `MATCH_ALGORITHM_VERSION` with the change), or
 * to retry pairs the adjudicator could not answer. Only pairs whose result
 * changed are written, and a pair a person approved or rejected is never
 * changed.
 *
 * The job is added to an ended run, whose page then shows what it counted.
 * Any ended run will do; this command works only the job it queued, never
 * anything else that is waiting.
 *
 *   npm run pipeline:rematch -- 3
 */
void runScript('pipeline:rematch', async (handle, env) => {
  assertMigrationsCurrent(handle.sqlite)
  const runId = readRunId(process.argv[2], 'npm run pipeline:rematch -- 3')
  const queued = queueRematch(handle.db, runId, Date.now())
  return `products matched again in run ${runId}: ${await workAddedJobs(handle, env, queued, 'match')}`
})
