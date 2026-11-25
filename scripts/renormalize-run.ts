import { assertMigrationsCurrent } from '@/db/migrations'
import { queueRenormalize } from '@/db/run-control'
import { readRunId, workAddedJobs } from './added-jobs'
import { runScript } from './run-script'

/**
 * Normalizes every product again, then exits: size, chemistry, pack count,
 * brand, line and scope, from the stored titles and specification tables.
 * Nothing is called. Use it after a rule or dictionary change in
 * `src/core/normalize/` (and bump `NORMALIZER_VERSION` with the change). Only
 * products whose result changed are written.
 *
 * The jobs are added to an ended run, whose page then shows what they
 * counted. Any ended run will do; this command works only the jobs it
 * queued, never anything else that is waiting.
 *
 *   npm run pipeline:renormalize -- 3
 */
void runScript('pipeline:renormalize', async (handle, env) => {
  assertMigrationsCurrent(handle.sqlite)
  const runId = readRunId(process.argv[2], 'npm run pipeline:renormalize -- 3')
  const queued = queueRenormalize(handle.db, runId, Date.now())
  return `products normalized again in run ${runId}: ${await workAddedJobs(handle, env, queued, 'normalize')}`
})
