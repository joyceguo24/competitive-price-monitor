import { type SQL, sql } from 'drizzle-orm'
import { check } from 'drizzle-orm/sqlite-core'
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core'

/**
 * Every enum is stored as text and guarded by a CHECK constraint (design doc
 * 4.1). The value lists live here so the schema, the zod schemas and the UI
 * share one source.
 */

export const RETAILER_ROLES = ['self', 'competitor'] as const
/** `api`: a data provider's API. `import`: a hand-entered file. */
export const ACQUIRE_MODES = ['api', 'import'] as const
export const SELLER_TYPES = ['first_party', 'third_party', 'unknown'] as const
export const PRODUCT_STATUSES = ['active', 'delisted'] as const
export const SNAPSHOT_KINDS = ['listing', 'detail'] as const
export const PRICE_STATUSES = ['ok', 'hidden', 'range', 'unavailable', 'parse_failed'] as const
export const AVAILABILITIES = ['in_stock', 'out_of_stock', 'limited', 'unknown'] as const
export const RUN_TRIGGERS = ['manual', 'scheduled'] as const
export const RUN_STATUSES = ['running', 'awaiting_decision', 'succeeded', 'failed', 'cancelled'] as const
export const JOB_STAGES = [
  'acquire',
  'extract',
  'normalize',
  'match',
  'simulate_costs',
  'compare',
  'recommend',
] as const
export const JOB_STATUSES = [
  'queued',
  'running',
  'succeeded',
  'partial',
  'failed',
  'blocked',
  'cancelled',
] as const
export const FETCH_TASK_STATUSES = ['pending', 'done', 'failed', 'blocked', 'skipped'] as const
export const MATCH_TYPES = ['exact', 'equivalent', 'comparable', 'undetermined'] as const
export const MATCH_METHODS = ['upc', 'brand_model', 'attributes', 'llm'] as const
export const MATCH_STATUSES = [
  'auto_accepted',
  'auto_rejected',
  'needs_review',
  'approved',
  'rejected',
  'superseded',
] as const
export const COST_SOURCES = ['simulated'] as const
export const STRATEGY_TYPES = ['match', 'beat_pct', 'beat_abs'] as const
export const COMPARISON_POSITIONS = ['cheaper', 'parity', 'pricier', 'not_comparable'] as const
export const RECOMMENDATION_ACTIONS = ['decrease', 'increase', 'hold'] as const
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
