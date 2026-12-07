import { sql } from 'drizzle-orm'
import { check, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { categories, products, retailers } from './catalog'
import {
  COMPARISON_POSITIONS,
  COST_SOURCES,
  enumCheck,
  inList,
  MATCH_STATUSES,
  MATCH_TYPES,
  RECOMMENDATION_ACTIONS,
  RECOMMENDATION_STATUSES,
  STRATEGY_TYPES,
  wholeNumbers,
} from './enums'
import { matches, priceObservations } from './observations'
import { pipelineRuns } from './runs'

/** Simulated cost and volume, generated once per product. */
export const productCosts = sqliteTable(
  'product_costs',
  {
    productId: integer('product_id')
      .primaryKey()
      .references(() => products.id),
    unitCostCents: integer('unit_cost_cents').notNull(),
    weeklyUnits: integer('weekly_units').notNull(),
    source: text('source', { enum: COST_SOURCES }).notNull(),
    seed: integer('seed').notNull(),
    basisPriceCents: integer('basis_price_cents').notNull(),
    generatedAt: integer('generated_at').notNull(),
  },
  (table) => [
    enumCheck('product_costs_source_check', table.source, COST_SOURCES),
    check('product_costs_unit_cost_check', sql`${table.unitCostCents} > 0`),
    check('product_costs_weekly_units_check', sql`${table.weeklyUnits} >= 0`),
    check('product_costs_basis_price_check', sql`${table.basisPriceCents} > 0`),
    check(
      'product_costs_whole_numbers_check',
      wholeNumbers(table.unitCostCents, table.weeklyUnits, table.basisPriceCents),
    ),
  ],
)

/**
 * Immutable strategy versions. Editing creates a new row; old rows stay so
 * past recommendations remain explainable. Several may be active at once.
 */
export const strategyConfigs = sqliteTable(
  'strategy_configs',
  {
    id: integer('id').primaryKey(),
    /** Null means the default for every category. */
    categoryId: integer('category_id').references(() => categories.id),
    name: text('name').notNull(),
    strategyType: text('strategy_type', { enum: STRATEGY_TYPES }).notNull(),
    params: text('params').notNull(),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [enumCheck('strategy_configs_strategy_type_check', table.strategyType, STRATEGY_TYPES)],
)

/** One row per self product per competitor per run. */
export const comparisons = sqliteTable(
  'comparisons',
  {
    id: integer('id').primaryKey(),
    pipelineRunId: integer('pipeline_run_id')
      .notNull()
      .references(() => pipelineRuns.id),
    sourceProductId: integer('source_product_id')
      .notNull()
      .references(() => products.id),
    competitorRetailerId: integer('competitor_retailer_id')
      .notNull()
      .references(() => retailers.id),
    matchId: integer('match_id').references(() => matches.id),
    // The match as it stood at compare time, so a later review does not rewrite a past run.
    matchType: text('match_type', { enum: MATCH_TYPES }),
    matchConfidence: real('match_confidence'),
    matchStatus: text('match_status', { enum: MATCH_STATUSES }),
    packRatioBps: integer('pack_ratio_bps'),
    selfObservationId: integer('self_observation_id').references(() => priceObservations.id),
    competitorObservationId: integer('competitor_observation_id').references(() => priceObservations.id),
    selfPriceCents: integer('self_price_cents'),
    competitorPriceCents: integer('competitor_price_cents'),
    /** The competitor price scaled to our pack size. */
    competitorEquivPriceCents: integer('competitor_equiv_price_cents'),
    gapCents: integer('gap_cents'),
    gapBps: integer('gap_bps'),
    position: text('position', { enum: COMPARISON_POSITIONS }).notNull(),
    exclusionReason: text('exclusion_reason'),
    /** JSON: the flags, the competitor's stock and regular price, the outlier check. Null on rows written before P0.7. */
    details: text('details'),
  },
  (table) => [
    uniqueIndex('comparisons_run_product_competitor_unique').on(
      table.pipelineRunId,
      table.sourceProductId,
      table.competitorRetailerId,
    ),
    enumCheck('comparisons_position_check', table.position, COMPARISON_POSITIONS),
    check(
      'comparisons_whole_numbers_check',
      wholeNumbers(
        table.packRatioBps,
        table.selfPriceCents,
        table.competitorPriceCents,
        table.competitorEquivPriceCents,
        table.gapCents,
        table.gapBps,
      ),
    ),
    check(
      'comparisons_match_type_check',
      sql`${table.matchType} is null or ${inList(table.matchType, MATCH_TYPES)}`,
    ),
    check(
      'comparisons_match_status_check',
      sql`${table.matchStatus} is null or ${inList(table.matchStatus, MATCH_STATUSES)}`,
    ),
  ],
)

/** A recommendation with its full derivation. */
export const priceRecommendations = sqliteTable(
  'price_recommendations',
  {
    id: integer('id').primaryKey(),
    pipelineRunId: integer('pipeline_run_id')
      .notNull()
      .references(() => pipelineRuns.id),
    /** The product's comparison row of the run, which names both observations and the match. Null only when the run compared nothing for the product. */
    comparisonId: integer('comparison_id').references(() => comparisons.id),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id),
    strategyConfigId: integer('strategy_config_id')
      .notNull()
      .references(() => strategyConfigs.id),
    currentPriceCents: integer('current_price_cents'),
    /** Before constraints. */
    targetPriceCents: integer('target_price_cents'),
    recommendedPriceCents: integer('recommended_price_cents'),
    action: text('action', { enum: RECOMMENDATION_ACTIONS }).notNull(),
    reasonCode: text('reason_code').notNull(),
    /** JSON, in the order the constraints were applied. */
    constraintsApplied: text('constraints_applied').notNull(),
    unitCostCents: integer('unit_cost_cents'),
    marginBeforeBps: integer('margin_before_bps'),
    marginAfterBps: integer('margin_after_bps'),
    estWeeklyMarginDeltaCents: integer('est_weekly_margin_delta_cents'),
    status: text('status', { enum: RECOMMENDATION_STATUSES }).notNull().default('proposed'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('price_recommendations_run_product_strategy_unique').on(
      table.pipelineRunId,
      table.productId,
      table.strategyConfigId,
    ),
    enumCheck('price_recommendations_action_check', table.action, RECOMMENDATION_ACTIONS),
    enumCheck('price_recommendations_status_check', table.status, RECOMMENDATION_STATUSES),
    check(
      'price_recommendations_whole_numbers_check',
      wholeNumbers(
        table.currentPriceCents,
        table.targetPriceCents,
        table.recommendedPriceCents,
        table.unitCostCents,
        table.marginBeforeBps,
        table.marginAfterBps,
        table.estWeeklyMarginDeltaCents,
      ),
    ),
    check(
      'price_recommendations_recommended_price_check',
      sql`${table.recommendedPriceCents} is null or ${table.recommendedPriceCents} > 0`,
    ),
  ],
)
