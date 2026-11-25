import { z } from 'zod'
import { assertMigrationsCurrent } from '@/db/migrations'
import { createJobRepository } from '@/db/repositories/jobs'
import { queueReparse } from '@/db/run-control'
import { drainQueue } from './drain-queue'
import { runScript } from './run-script'

const runIdSchema = z.string().regex(/^[1-9]\d{0,8}$/, 'Give the number of the run, for example: npm run pipeline:reparse -- 2')

/**
 * Parses an ended run's archived responses again, then exits. Nothing is
 * called: parsing reads the archive under `data/raw/`, and this command works
 * only the parse jobs it queued, never anything else that is waiting. Use it
 * for a run whose collection failed part-way, so the prices it did collect
 * are not lost, or after a parser fix. Parsing an older run again never
 * overwrites newer values. A parse job cannot be cancelled from the
 * dashboard; it ends by itself or at the job time limit.
 *
 *   npm run pipeline:reparse -- 2
 */
void runScript('pipeline:reparse', async (handle, env) => {
  assertMigrationsCurrent(handle.sqlite)
  const runId = Number(runIdSchema.parse(process.argv[2] ?? ''))
  const queued = queueReparse(handle.db, runId, Date.now())
  const jobIds = queued.map((job) => job.id)
  if ((await drainQueue(handle, env, jobIds)) === 'left_to_worker') return `run ${runId}: ${queued.length} parse job(s) queued for the running worker`
  const jobs = createJobRepository(handle.db)
  const outcomes = queued.map((job) => jobs.findById(job.id)).map((job) => `${job?.status ?? 'unknown'}${job?.errorCode ? ` (${job.errorCode})` : ''}`)
  if (outcomes.some((outcome) => outcome !== 'succeeded')) process.exitCode = 1
  return `run ${runId} parsed again: ${outcomes.join(', ')}`
})
