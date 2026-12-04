import { and, desc, eq, isNotNull, type SQL } from 'drizzle-orm'
import { strategyParamsSchema, type StrategyParams } from '@/core/pricing/strategy-params'
import { profileIdOf } from '@/core/profiles/registry'
import type { ProfileId } from '@/core/profiles/types'
import type { RunStatus } from '@/core/runs/stepper'
import type { Executor } from '../connection'
import { readJsonColumn } from '../json-columns'
import { runKpisSchema, type StoredCompetitorKpis, type StoredStrategyKpis } from '../pricing-json'
import { categories, pipelineRuns, retailers, strategyConfigs } from '../schema'

/**
 * The run the Compare and Recommendations pages show, with the figures the
 * compare and recommend steps stored on it (design doc 9.4).
 */

export type CompetitorFigures = StoredCompetitorKpis & Readonly<{ retailerName: string }>

export type StrategyFigures = StoredStrategyKpis &
  Readonly<{
    name: string
    strategyType: (typeof strategyConfigs.$inferSelect)['strategyType']
    /** False for a version that has since been edited or retired. */
    isActive: boolean
    /** The kinds of match this version lets move a price. Null when the strategy is gone or its settings cannot be read. */
    actsOn: readonly StrategyParams['eligible_match_types'][number][] | null
  }>

export type PricingRun = Readonly<{
  id: number
  /** The run's root category, and the profile that names its groups and its unit. */
  categoryId: number
  categoryName: string
  profile: ProfileId
  status: RunStatus
  finishedAt: number | null
  /** The moment the prices were judged fresh against. */
  asOf: number
  /** When the figures were worked out: later than `asOf` when an ended run was compared again. */
  computedAt: number
  /** Our products in the comparison whose prices are made up. */
  simulatedProducts: number
  competitors: readonly CompetitorFigures[]
  strategies: readonly StrategyFigures[]
}>

const UNKNOWN = 'Unknown'

/** The run asked for, whatever its category; else the newest of the category; else the newest of any. */
const runCondition = (runId: number | undefined, categoryId: number | undefined): SQL | undefined => {
  if (runId !== undefined) return eq(pipelineRuns.id, runId)
  return categoryId === undefined ? undefined : eq(pipelineRuns.categoryId, categoryId)
}

/**
 * The run asked for, or the newest run of a root category that has been
 * compared (of any category when none is given). A run asked for by number is
 * given whatever its category. Null when there is none, or when its figures
 * are not in a shape this code can read.
 */
export function loadPricingRun(executor: Executor, runId?: number, categoryId?: number): PricingRun | null {
  const row = executor
    .select({ run: pipelineRuns, categoryName: categories.name, matchingProfile: categories.matchingProfile })
    .from(pipelineRuns)
    .innerJoin(categories, eq(categories.id, pipelineRuns.categoryId))
    .where(and(isNotNull(pipelineRuns.kpis), runCondition(runId, categoryId)))
    .orderBy(desc(pipelineRuns.id))
    .limit(1)
    .get()
  const kpis = row === undefined || row.run.kpis === null ? null : readJsonColumn(runKpisSchema, row.run.kpis)
  if (row === undefined || kpis === null) return null
  const retailerNames = new Map(executor.select({ id: retailers.id, name: retailers.name }).from(retailers).all().map((retailer) => [retailer.id, retailer.name]))
  const strategies = new Map(executor.select().from(strategyConfigs).all().map((strategy) => [strategy.id, strategy]))
  return {
    id: row.run.id,
    categoryId: row.run.categoryId,
    categoryName: row.categoryName,
    profile: profileIdOf(row.matchingProfile),
    status: row.run.status,
    finishedAt: row.run.finishedAt,
    asOf: kpis.as_of,
    computedAt: kpis.computed_at,
    simulatedProducts: kpis.simulated_products,
    competitors: kpis.competitors.map((figures) => ({ ...figures, retailerName: retailerNames.get(figures.retailer_id) ?? UNKNOWN })),
    strategies: kpis.strategies.map((figures) => {
      const strategy = strategies.get(figures.strategy_config_id)
      const params = strategy === undefined ? null : readJsonColumn(strategyParamsSchema, strategy.params)
      return { ...figures, name: strategy?.name ?? UNKNOWN, strategyType: strategy?.strategyType ?? 'match', isActive: strategy?.isActive ?? false, actsOn: params?.eligible_match_types ?? null }
    }),
  }
}
