import { and, desc, eq, isNotNull } from 'drizzle-orm'
import { strategyParamsSchema, type StrategyParams } from '@/core/pricing/strategy-params'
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
  categoryName: string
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

/**
 * The run asked for, or the newest run that has been compared. Null when
 * there is none, or when its figures are not in a shape this code can read.
 */
export function loadPricingRun(executor: Executor, runId?: number): PricingRun | null {
  const row = executor
    .select({ run: pipelineRuns, categoryName: categories.name })
    .from(pipelineRuns)
    .innerJoin(categories, eq(categories.id, pipelineRuns.categoryId))
    .where(and(isNotNull(pipelineRuns.kpis), runId === undefined ? undefined : eq(pipelineRuns.id, runId)))
    .orderBy(desc(pipelineRuns.id))
    .limit(1)
    .get()
  const kpis = row === undefined || row.run.kpis === null ? null : readJsonColumn(runKpisSchema, row.run.kpis)
  if (row === undefined || kpis === null) return null
  const retailerNames = new Map(executor.select({ id: retailers.id, name: retailers.name }).from(retailers).all().map((retailer) => [retailer.id, retailer.name]))
  const strategies = new Map(executor.select().from(strategyConfigs).all().map((strategy) => [strategy.id, strategy]))
  return {
    id: row.run.id,
    categoryName: row.categoryName,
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
