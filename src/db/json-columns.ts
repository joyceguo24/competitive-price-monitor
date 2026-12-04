import { DEFAULTS } from '@/config/defaults'
import { MATCH_RULES } from '@/core/match/types'
import { verdictSchema } from '@/core/match/verdict'
import { ATTRIBUTE_SOURCES, CHEMISTRIES, PERFORMANCE_TIERS, RECHARGEABLE_VALUES, SIZES } from '@/core/normalize/types'
import { CATEGORY_PROFILE_IDS, type ProfileId } from '@/core/profiles/types'
import { z } from 'zod'
import { DbError } from './errors'
import { MATCH_STATUSES, MATCH_TYPES } from './schema/enums'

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
  min_delay_ms: z.number().int().nonnegative().max(DEFAULTS.serpApi.maxPacingDelayMs),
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

const attributeSourceSchema = z.enum(ATTRIBUTE_SOURCES)

/** A value, where it was read, and the lower-precedence source that disagreed, if one did. */
const attributeOf = <T extends z.ZodType>(value: T) =>
  z.object({
    value,
    source: attributeSourceSchema,
    conflict: z.object({ value, source: attributeSourceSchema }).nullable(),
  })

const packCountSchema = z.number().int().positive().nullable()

/** A battery's normalized attribute record (`products.attributes`, design doc 6.1). The vocabularies live in `src/core/normalize`. */
const batteryAttributesSchema = z.object({
  schema_version: z.literal(1),
  size: attributeOf(z.enum(SIZES)),
  chemistry: attributeOf(z.enum(CHEMISTRIES)),
  rechargeable: attributeOf(z.enum(RECHARGEABLE_VALUES)),
  pack_count: attributeOf(packCountSchema),
  brand: z.object({
    value: z.string().min(1).nullable(),
    source: attributeSourceSchema,
    is_known: z.boolean(),
  }),
  product_line: z.object({
    value: z.string().min(1).nullable(),
    source: attributeSourceSchema,
  }),
  performance_tier: z.enum(PERFORMANCE_TIERS),
  capacity_mah: z.object({
    value: z.number().int().positive().nullable(),
    source: attributeSourceSchema,
  }),
  is_multi_size: z.boolean(),
  attribute_conflict: z.boolean(),
})

/** One of a profile's key values: from its vocabulary (`src/core/profiles/<profile>`), or `unknown`. */
const slotValueSchema = z.string().min(1).max(64)

/**
 * The attribute record of a product of any other profile (`src/core/profiles/types.ts`): the same keys as a
 * battery's, whose three matching keys take the profile's own vocabulary, with the profile named and the
 * facts shown beside them.
 */
const categoryAttributesSchema = z.object({
  schema_version: z.literal(2),
  profile: z.enum(CATEGORY_PROFILE_IDS),
  size: attributeOf(slotValueSchema),
  chemistry: attributeOf(slotValueSchema),
  rechargeable: attributeOf(slotValueSchema),
  pack_count: attributeOf(packCountSchema),
  brand: z.object({
    value: z.string().min(1).nullable(),
    source: attributeSourceSchema,
    is_known: z.boolean(),
  }),
  product_line: z.object({
    value: z.string().min(1).nullable(),
    source: attributeSourceSchema,
  }),
  performance_tier: z.enum(PERFORMANCE_TIERS),
  capacity_mah: z.object({ value: z.null(), source: z.literal('none') }),
  is_multi_size: z.boolean(),
  attribute_conflict: z.boolean(),
  details: z.record(z.string().min(1).max(64), z.string().max(200)),
})

/** A product's normalized attribute record: a battery's (version 1, unchanged since batteries were the only category) or another profile's (version 2). */
export const productAttributesSchema = z.discriminatedUnion('schema_version', [batteryAttributesSchema, categoryAttributesSchema])
export type StoredProductAttributes = z.infer<typeof productAttributesSchema>
export type StoredBatteryAttributes = z.infer<typeof batteryAttributesSchema>
export type StoredCategoryAttributes = z.infer<typeof categoryAttributesSchema>

/** The profile a stored record was written by: version 1 records are batteries', the only kind before profiles. */
export const profileOfStoredAttributes = (attributes: StoredProductAttributes | null): ProfileId =>
  attributes !== null && attributes.schema_version === 2 ? attributes.profile : 'batteries'

const evidenceSideSchema = z.strictObject({
  brand: z.string().min(1).nullable(),
  model: z.string().min(1).nullable(),
  upc: z.string().min(1).nullable(),
  in_scope: z.boolean(),
  // A battery's values, or another profile's: see `src/core/profiles/types.ts`.
  size: slotValueSchema,
  chemistry: slotValueSchema,
  rechargeable: slotValueSchema,
  pack_count: packCountSchema,
  pack_assumed: z.boolean(),
  product_line: z.string().min(1).nullable(),
  tier: z.enum(PERFORMANCE_TIERS),
  has_conflict: z.boolean(),
})

const decisionBasisSchema = evidenceSideSchema.pick({ brand: true, size: true, chemistry: true, pack_count: true, product_line: true })

/**
 * Why a pair is a match (`matches.evidence`, design doc 7.5): the rule that
 * paired the two, both products as the rule saw them, what the adjudicator
 * said if it was asked, and the values a person's decision rested on. It
 * holds nothing that differs from one run to the next, so matching the same
 * products again stores the same text.
 */
export const matchEvidenceSchema = z.strictObject({
  schema_version: z.literal(1),
  rule: z.enum(MATCH_RULES),
  source: evidenceSideSchema,
  target: evidenceSideSchema,
  verdict: verdictSchema.nullable(),
  decided_on: z
    .strictObject({
      source: decisionBasisSchema,
      target: decisionBasisSchema,
      /** What the pair was before a person first decided it, so their decision can be scored against what the matching said. */
      was: z.strictObject({ status: z.enum(MATCH_STATUSES), match_type: z.enum(MATCH_TYPES) }),
    })
    .nullable(),
})
export type MatchEvidence = z.infer<typeof matchEvidenceSchema>

export function parseJsonColumn<T>(schema: z.ZodType<T>, text: string, column: string): T {
  try {
    return schema.parse(JSON.parse(text))
  } catch (error) {
    throw new DbError('invalid_json_column', `Stored JSON in ${column} does not match its schema`, { cause: error })
  }
}

/** The stored value, or null when the text is not JSON or does not match its schema. For readers that can carry on without it. */
export function readJsonColumn<T>(schema: z.ZodType<T>, text: string): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export function serializeJsonColumn<T>(schema: z.ZodType<T>, value: unknown, column: string): string {
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw new DbError('invalid_json_column', `Value for ${column} does not match its schema`, { cause: parsed.error })
  }
  return JSON.stringify(parsed.data)
}
