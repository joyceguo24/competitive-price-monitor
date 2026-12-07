import { DEFAULTS } from '@/config/defaults'
import type { AppEnv } from '@/config/env'
import type { Db } from '@/db/connection'
import type { Logger } from '@/lib/logger'
import type { StageHandlers } from '../stage'
import { createCompareStage } from './compare'
import { createRecommendStage } from './recommend'
import { createSimulateCostsStage } from './simulate-costs'

/** The three stages after matching: simulated costs, the comparison, the recommendations. */

type Options = Readonly<{ db: Db; env: AppEnv; log: Logger; now: () => number }>

export function createPricingStages({ db, env, log, now }: Options): Pick<StageHandlers, 'simulate_costs' | 'compare' | 'recommend'> {
  const { compare, freshness, pricing, simulation } = DEFAULTS
  return {
    simulate_costs: createSimulateCostsStage({
      db,
      dataDir: env.dataDir,
      seed: env.simulationSeed,
      settings: simulation,
      maxFileBytes: simulation.maxFileBytes,
      maxFileRows: simulation.maxFileRows,
      now,
      log,
    }),
    compare: createCompareStage({
      db,
      settings: { maxAgeMs: freshness.maxAgeMs, maxPairGapMs: freshness.maxPairGapMs, parityBps: compare.parityBps, packRatioBps: pricing.packRatioBps, outlier: compare.outlier },
      now,
      log,
    }),
    recommend: createRecommendStage({ db, now, log }),
  }
}
