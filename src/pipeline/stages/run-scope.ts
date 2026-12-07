import type { Db } from '@/db/connection'
import { createJobRepository, type Job } from '@/db/repositories/jobs'
import type { PipelineRun } from '@/db/repositories/pipeline-runs'
import { createRetailerRepository, type Retailer } from '@/db/repositories/retailers'
import { StageInterrupt, type StageContext, type StageResult } from '../stage'

/** What the stages that work on a whole run share: who is in it, and when its prices are judged. */

export type RunRetailers = Readonly<{ self: Retailer | null; competitors: readonly Retailer[] }>

/** The retailers of the run's plan: ours, and each competitor. */
export function retailersOf(db: Db, run: PipelineRun): RunRetailers {
  const repository = createRetailerRepository(db)
  const ids = [...new Set(run.config.plan.flatMap((step) => (step.retailerId === null ? [] : [step.retailerId])))]
  const retailers = ids.flatMap((id) => repository.findById(id) ?? [])
  return { self: retailers.find((retailer) => retailer.role === 'self') ?? null, competitors: retailers.filter((retailer) => retailer.role === 'competitor') }
}

/**
 * The moment a run's prices are judged against: now while it runs, the
 * moment it ended once it has. Comparing an ended run again must give the
 * answer the run would have given, not call every price stale ten days on.
 */
export const asOfRun = (run: PipelineRun, now: number): number => run.finishedAt ?? now

export const failed = (errorCode: string, errorDetail: string): StageResult => ({ status: 'failed', errorCode, errorDetail })

/** The step each of these builds on, with the name a person knows it by. */
const BUILDS_ON: Readonly<Partial<Record<Job['stage'], Readonly<{ stage: Job['stage']; name: string }>>>> = {
  compare: { stage: 'simulate_costs', name: 'cost' },
  recommend: { stage: 'compare', name: 'compare' },
}
/** How a job ends when it did its work, with gaps or without. */
const FINISHED: readonly Job['status'][] = ['succeeded', 'partial']

/**
 * Why a job must do nothing: the step it builds on was queued before it in
 * the same run and has not finished. Null when it may run.
 *
 * A run in progress works one step after another and never comes here. An
 * ended run that is compared again gets its three jobs at once, and nothing
 * else would stop the later two from replacing the run's rows with figures
 * built on what a failed step left behind. Only a finished step is built on:
 * one that failed, was cancelled or stopped for a decision is not, and
 * neither is one still waiting or in hand, should jobs ever be picked up out
 * of order.
 */
export function unfinishedEarlierStep(db: Db, job: Job): StageResult | null {
  const builtOn = BUILDS_ON[job.stage]
  if (builtOn === undefined) return null
  const earlier = createJobRepository(db)
    .findByRun(job.pipelineRunId)
    .filter((other) => other.stage === builtOn.stage && other.id < job.id)
    .at(-1)
  if (earlier === undefined || FINISHED.includes(earlier.status)) return null
  const why = earlier.errorCode === null ? earlier.status : `${earlier.status}: ${earlier.errorCode}`
  return failed('earlier_step_unfinished', `The ${builtOn.name} step before this one did not finish (${why}), so this step did nothing and what is on file is unchanged. Put that step right, then compare the run again`)
}

/** Call before every write: a cancel takes effect here, and a job that was taken back writes nothing. */
export function assertStillOurs(context: StageContext): void {
  context.checkpoint()
  if (context.signal.aborted) throw new StageInterrupt('lost')
}
