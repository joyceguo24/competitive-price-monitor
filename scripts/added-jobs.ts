import { z } from 'zod'
import type { AppEnv } from '@/config/env'
import type { DatabaseHandle } from '@/db/connection'
import { createJobRepository, type Job } from '@/db/repositories/jobs'
import { drainQueue } from './drain-queue'

/** Statuses of a job that did its work. */
const FINISHED: readonly string[] = ['succeeded', 'partial']

const runIdSchema = z.string().regex(/^[1-9]\d{0,8}$/)

/** The run number given on the command line. `example` is shown when it is missing or not a number. */
export function readRunId(argument: string | undefined, example: string): number {
  const parsed = runIdSchema.safeParse(argument ?? '')
  if (!parsed.success) throw new Error(`Give the number of the run, for example: ${example}`)
  return Number(parsed.data)
}

/**
 * Works the jobs a command just added to an ended run, and nothing else that
 * is waiting, then says how each ended. If the long-lived worker is running,
 * the jobs are left to it. Sets a failing exit code if any job did not
 * finish; a job that finished with gaps (`partial`) is not a failure. Such a job cannot be cancelled from the dashboard; it ends by
 * itself or at the job time limit.
 */
export async function workAddedJobs(handle: DatabaseHandle, env: AppEnv, queued: readonly Job[], what: string): Promise<string> {
  const jobIds = queued.map((job) => job.id)
  if ((await drainQueue(handle, env, jobIds)) === 'left_to_worker') return `${queued.length} ${what} job(s) queued for the running worker`
  const jobs = createJobRepository(handle.db)
  const outcomes = jobIds.map((id) => jobs.findById(id)).map((job) => `${job?.status ?? 'unknown'}${job?.errorCode ? ` (${job.errorCode})` : ''}`)
  if (jobIds.some((id) => !FINISHED.includes(jobs.findById(id)?.status ?? ''))) process.exitCode = 1
  return outcomes.join(', ')
}
