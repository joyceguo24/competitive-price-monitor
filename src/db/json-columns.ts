import { z } from 'zod'
import { DbError } from './errors'

/**
 * JSON columns are stored as text, carry a `schema_version`, and pass through
 * a zod schema on every read and write (design doc 4.1).
 */

export const allowedHostsSchema = z.object({
  schema_version: z.literal(1),
  hosts: z.array(z.string().trim().min(1)),
})
export type AllowedHosts = z.infer<typeof allowedHostsSchema>

export const pacingSchema = z.object({
  schema_version: z.literal(1),
  min_delay_ms: z.number().int().nonnegative(),
  max_pages_per_query: z.number().int().positive(),
})
export type Pacing = z.infer<typeof pacingSchema>

const JOB_STAGE_VALUES = ['acquire', 'extract', 'normalize', 'match', 'simulate_costs', 'compare', 'recommend'] as const
const JOB_STEP_VALUES = ['collect', 'match', 'compare', 'recommend'] as const

/** `pipeline_runs.config_snapshot`: what the run was started with, so a past run stays explainable. */
export const runConfigSnapshotSchema = z.object({
  schema_version: z.literal(1),
  plan: z
    .array(
      z.object({
        stage: z.enum(JOB_STAGE_VALUES),
        retailerId: z.number().int().positive().nullable(),
        step: z.enum(JOB_STEP_VALUES),
      }),
    )
    .min(1),
  strategy_config_ids: z.array(z.number().int().positive()),
  defaults: z.record(z.string(), z.unknown()),
})
export type RunConfigSnapshot = z.infer<typeof runConfigSnapshotSchema>

/** `jobs.params`: where the job sits in its run's plan. */
export const jobParamsSchema = z.object({
  schema_version: z.literal(1),
  plan_index: z.number().int().nonnegative(),
})
export type JobParams = z.infer<typeof jobParamsSchema>

/** What a finished job counted (`jobs.stats`): whole numbers by name. */
export const jobStatsSchema = z.object({ schema_version: z.literal(1) }).catchall(z.number())

/** What a detail response said about a product, in the source's own words. Normalized in P0.5. */
export const rawAttributesSchema = z.object({
  schema_version: z.literal(1),
  source: z.string().min(1),
  specifications: z.record(z.string(), z.string()),
  pack_quantity: z.number().int().positive().nullable(),
  store_sku: z.string().nullable(),
  upc_raw: z.string().nullable(),
})
export type RawAttributes = z.infer<typeof rawAttributesSchema>

export function parseJsonColumn<T>(schema: z.ZodType<T>, text: string, column: string): T {
  try {
    return schema.parse(JSON.parse(text))
  } catch (error) {
    throw new DbError('invalid_json_column', `Stored JSON in ${column} does not match its schema`, { cause: error })
  }
}

export function serializeJsonColumn<T>(schema: z.ZodType<T>, value: unknown, column: string): string {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw new DbError('invalid_json_column', `Value for ${column} does not match its schema`, { cause: parsed.error })
  }
  return JSON.stringify(parsed.data)
}
