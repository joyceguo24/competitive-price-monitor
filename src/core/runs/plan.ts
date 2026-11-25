/**
 * A pipeline run is an ordered chain of jobs (design doc 12). The plan is
 * fixed when the run starts and stored in its config snapshot; the worker
 * enqueues the next step each time one succeeds.
 */

export const JOB_STAGES = [
  'acquire',
  'extract',
  'normalize',
  'match',
  'simulate_costs',
  'compare',
  'recommend',
] as const
export type JobStage = (typeof JOB_STAGES)[number]

/** The job-backed steps of the dashboard stepper. "Categories" comes before these and has no jobs. */
export const JOB_STEPS = ['collect', 'match', 'compare', 'recommend'] as const
export type JobStepKey = (typeof JOB_STEPS)[number]

export const STEP_LABELS: Readonly<Record<JobStepKey, string>> = {
  collect: 'Collect',
  match: 'Match',
  compare: 'Compare',
  recommend: 'Recommend',
}

export const STAGE_LABELS: Readonly<Record<JobStage, string>> = {
  acquire: 'Collecting prices',
  extract: 'Reading the responses',
  normalize: 'Normalizing products',
  match: 'Matching products',
  simulate_costs: 'Simulating costs',
  compare: 'Comparing prices',
  recommend: 'Recommending prices',
}

const STAGE_STEP: Readonly<Record<JobStage, JobStepKey>> = {
  acquire: 'collect',
  extract: 'collect',
  normalize: 'collect',
  match: 'match',
  simulate_costs: 'compare',
  compare: 'compare',
  recommend: 'recommend',
}

const PER_RETAILER_STAGES: readonly JobStage[] = ['acquire', 'extract', 'normalize']
const SHARED_STAGES: readonly JobStage[] = ['match', 'simulate_costs', 'compare', 'recommend']

export type PlanStep = Readonly<{
  stage: JobStage
  /** Null for stages that work across retailers. */
  retailerId: number | null
  step: JobStepKey
}>

export type PlanRetailer = Readonly<{ id: number; role: 'self' | 'competitor' }>

/** Each retailer is collected in turn, our own first, then the shared stages run once. */
export function buildRunPlan(retailers: readonly PlanRetailer[]): readonly PlanStep[] {
  if (retailers.length === 0) return []
  const ordered = [...retailers].sort(
    (left, right) => Number(left.role !== 'self') - Number(right.role !== 'self') || left.id - right.id,
  )
  const toStep = (stage: JobStage, retailerId: number | null): PlanStep => ({
    stage,
    retailerId,
    step: STAGE_STEP[stage],
  })
  return [
    ...ordered.flatMap((retailer) => PER_RETAILER_STAGES.map((stage) => toStep(stage, retailer.id))),
    ...SHARED_STAGES.map((stage) => toStep(stage, null)),
  ]
}
