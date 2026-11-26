import { sql } from 'drizzle-orm'
import { check, index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { products, timestamps } from './catalog'
import {
  AVAILABILITIES,
  enumCheck,
  MATCH_METHODS,
  MATCH_STATUSES,
  MATCH_TYPES,
  PRICE_STATUSES,
  SNAPSHOT_KINDS,
  wholeNumbers,
} from './enums'
import { jobs, pipelineRuns, snapshots } from './runs'

/**
 * Price facts parsed from snapshots. Rows are never edited: a re-extract with
 * a newer parser inserts a new row and stamps `superseded_at` on the old one.
 */
export const priceObservations = sqliteTable(
  'price_observations',
  {
    id: integer('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id),
    snapshotId: integer('snapshot_id')
      .notNull()
      .references(() => snapshots.id),
    extractorVersion: integer('extractor_version').notNull(),
    jobId: integer('job_id').references(() => jobs.id),
    pipelineRunId: integer('pipeline_run_id').references(() => pipelineRuns.id),
    /** When the response was fetched or the price was read, not when the job started. */
    observedAt: integer('observed_at').notNull(),
    pageKind: text('page_kind', { enum: SNAPSHOT_KINDS }).notNull(),
    /** What a shopper pays now. */
    priceCents: integer('price_cents'),
    /** The list or was price. */
    regularPriceCents: integer('regular_price_cents'),
    isPromo: integer('is_promo', { mode: 'boolean' }).notNull().default(false),
    promoText: text('promo_text'),
    priceStatus: text('price_status', { enum: PRICE_STATUSES }).notNull(),
    availability: text('availability', { enum: AVAILABILITIES }).notNull().default('unknown'),
    storeId: text('store_id'),
    zipCode: text('zip_code'),
    supersededAt: integer('superseded_at'),
  },
  (table) => [
    // The time is part of the key because one price sheet can hold several dates for an item.
    // A data-API response still speaks once per product: the repository's `record` sees to that.
    uniqueIndex('price_observations_snapshot_product_version_observed_unique').on(
      table.snapshotId,
      table.productId,
      table.extractorVersion,
      table.observedAt,
    ),
    index('price_observations_product_observed_idx').on(table.productId, sql`${table.observedAt} desc`),
    enumCheck('price_observations_page_kind_check', table.pageKind, SNAPSHOT_KINDS),
    enumCheck('price_observations_price_status_check', table.priceStatus, PRICE_STATUSES),
    enumCheck('price_observations_availability_check', table.availability, AVAILABILITIES),
    // A zero or negative price can never be stored, and a price exists only when the status is ok.
    check(
      'price_observations_price_matches_status_check',
      sql`(${table.priceStatus} = 'ok' and ${table.priceCents} is not null and ${table.priceCents} > 0) or (${table.priceStatus} <> 'ok' and ${table.priceCents} is null)`,
    ),
    check('price_observations_whole_cents_check', wholeNumbers(table.priceCents, table.regularPriceCents)),
    check(
      'price_observations_regular_price_check',
      sql`${table.regularPriceCents} is null or ${table.regularPriceCents} > 0`,
    ),
  ],
)

/** Cache, cost ledger and audit record for LLM adjudication. */
export const llmCalls = sqliteTable(
  'llm_calls',
  {
    id: integer('id').primaryKey(),
    purpose: text('purpose').notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    inputHash: text('input_hash').notNull(),
    request: text('request').notNull(),
    response: text('response'),
    stopReason: text('stop_reason'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    costMicrousd: integer('cost_microusd'),
    latencyMs: integer('latency_ms'),
    /** One of `LLM_CALL_STATUSES`. Checked by the repository on the way in and out; the column itself carries no constraint. */
    status: text('status').notNull(),
    pipelineRunId: integer('pipeline_run_id').references(() => pipelineRuns.id),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [uniqueIndex('llm_calls_cache_key_unique').on(table.model, table.promptVersion, table.inputHash)],
)

/**
 * Product pairs and their review state. Rejected rows are kept permanently:
 * they stop a re-run proposing the same pair again.
 */
export const matches = sqliteTable(
  'matches',
  {
    id: integer('id').primaryKey(),
    /** The self retailer's product. */
    sourceProductId: integer('source_product_id')
      .notNull()
      .references(() => products.id),
    /** The competitor's product. */
    targetProductId: integer('target_product_id')
      .notNull()
      .references(() => products.id),
    matchType: text('match_type', { enum: MATCH_TYPES }).notNull(),
    confidence: real('confidence').notNull(),
    method: text('method', { enum: MATCH_METHODS }).notNull(),
    packRatioBps: integer('pack_ratio_bps'),
    evidence: text('evidence').notNull(),
    llmCallId: integer('llm_call_id').references(() => llmCalls.id),
    algorithmVersion: integer('algorithm_version').notNull(),
    status: text('status', { enum: MATCH_STATUSES }).notNull(),
    reviewReason: text('review_reason'),
    needsRecheck: integer('needs_recheck', { mode: 'boolean' }).notNull().default(false),
    reviewedAt: integer('reviewed_at'),
    reviewNote: text('review_note'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('matches_source_target_unique').on(table.sourceProductId, table.targetProductId),
    index('matches_target_idx').on(table.targetProductId),
    enumCheck('matches_match_type_check', table.matchType, MATCH_TYPES),
    enumCheck('matches_method_check', table.method, MATCH_METHODS),
    enumCheck('matches_status_check', table.status, MATCH_STATUSES),
    check('matches_distinct_products_check', sql`${table.sourceProductId} <> ${table.targetProductId}`),
    check('matches_confidence_check', sql`${table.confidence} >= 0 and ${table.confidence} <= 1`),
    check('matches_pack_ratio_check', sql`${table.packRatioBps} is null or ${table.packRatioBps} > 0`),
    check('matches_whole_numbers_check', wholeNumbers(table.packRatioBps)),
  ],
)
