import { type SQL, sql } from 'drizzle-orm'
import { check } from 'drizzle-orm/sqlite-core'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'

// Job and run vocabularies belong to the pipeline logic in src/core; the schema reuses them.
export { JOB_STAGES } from '../../core/runs/plan'
export { JOB_STATUSES, RUN_STATUSES } from '../../core/runs/stepper'
// Price vocabularies belong to the extractors' output in src/core.
export { AVAILABILITIES, PRICE_STATUSES } from '../../core/prices/price-fact'

/**
 * Every enum is stored as text and guarded by a CHECK constraint (design doc
 * 4.1). The value lists live here so the schema, the zod schemas and the UI
 * share one source.
 */

export const RETAILER_ROLES = ['self', 'competitor'] as const
/** `api`: a data provider's API. `import`: a hand-entered file. `direct`: the retailer's own pages, read politely (decision 21). */
export const ACQUIRE_MODES = ['api', 'import', 'direct'] as const
export const SELLER_TYPES = ['first_party', 'third_party', 'unknown'] as const
export const PRODUCT_STATUSES = ['active', 'delisted'] as const
export const SNAPSHOT_KINDS = ['listing', 'detail'] as const
export const RUN_TRIGGERS = ['manual', 'scheduled'] as const
export const FETCH_TASK_STATUSES = ['pending', 'done', 'failed', 'blocked', 'skipped'] as const
export const MATCH_TYPES = ['exact', 'equivalent', 'comparable', 'undetermined'] as const
export const MATCH_METHODS = ['upc', 'brand_model', 'attributes', 'llm'] as const
/** What a person says a pair is, when labelling the golden set (design doc 7.6). */
export const GOLDEN_LABELS = ['exact', 'equivalent', 'neither'] as const

/**
 * How a stored adjudicator call ended. Every one of them was answered by the
 * model and paid for; a call that could not be made at all is not stored.
 */
export const LLM_CALL_STATUSES = ['succeeded', 'refused', 'truncated', 'invalid'] as const

export const MATCH_STATUSES = [
  'auto_accepted',
  'auto_rejected',
  'needs_review',
  'approved',
  'rejected',
  'superseded',
] as const
export const COST_SOURCES = ['simulated'] as const
// Comparison and recommendation vocabularies belong to the pricing logic in src/core.
export { COMPARISON_POSITIONS } from '../../core/compare/types'
export { RECOMMENDATION_ACTIONS, STRATEGY_TYPES } from '../../core/pricing/types'
/** `error`: the row was left out. `warning`: the row was imported and needs confirming. */
export const ISSUE_SEVERITIES = ['error', 'warning'] as const
export const RECOMMENDATION_STATUSES = ['proposed', 'accepted', 'dismissed'] as const

const ENUM_VALUE = /^[a-z_]+$/

/** `column IN ('a', 'b')` as a SQL fragment. Values are compile-time constants. */
export function inList(column: SQLiteColumn, values: readonly string[]): SQL {
  const invalid = values.find((value) => !ENUM_VALUE.test(value))
  if (invalid !== undefined) {
    throw new Error(`Enum value is not a plain identifier: ${invalid}`)
  }
  return sql`${column} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`
}

/**
 * True when every listed column is null or a whole number. SQLite stores
 * 15.87 in an INTEGER column as a REAL without complaint, so cents and basis
 * points are checked explicitly: a dollar amount can never be saved as cents.
 */
export function wholeNumbers(...columns: readonly SQLiteColumn[]): SQL {
  return sql.join(
    columns.map((column) => sql`(${column} is null or typeof(${column}) = 'integer')`),
    sql` and `,
  )
}

export function enumCheck(name: string, column: SQLiteColumn, values: readonly string[]) {
  return check(name, inList(column, values))
}
