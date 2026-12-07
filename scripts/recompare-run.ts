import { assertMigrationsCurrent } from '@/db/migrations'
import { queueRecompare } from '@/db/run-control'
import { readRunId, workAddedJobs } from './added-jobs'
import { runScript } from './run-script'

/**
 * Compares an ended run again, then exits: simulated costs for products that
 * have none, the comparison with each competitor, and the recommendations.
 * Nothing is collected and no call is made: the run's own prices are used,
 * with the matches as they stand now and the strategies active now. Use it
 * after reviewing matches, editing the cost file, or changing a strategy or
 * a rule.
 *
 * The run's comparisons, recommendations and figures are replaced. The jobs
 * are added to the ended run, whose page then shows what they counted. This
 * command works only the jobs it queued, never anything else that is waiting.
 *
 *   npm run pipeline:recompare -- 3
 */
void runScript('pipeline:recompare', async (handle, env) => {
  assertMigrationsCurrent(handle.sqlite)
  const runId = readRunId(process.argv[2], 'npm run pipeline:recompare -- 3')
  const queued = queueRecompare(handle.db, runId, Date.now())
  return `run ${runId} compared again (costs, compare, recommend): ${await workAddedJobs(handle, env, queued, 'compare')}`
})
