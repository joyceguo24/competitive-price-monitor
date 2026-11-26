import { z } from 'zod'
import { KNOWN_SIZES } from '../normalize/types'

/**
 * What the adjudicator says about one pair (design doc 8). The sizes and pack
 * counts are what it read for itself from the product text: they are checked
 * against the normalizer's, and a disagreement sends the pair to a person.
 * Whatever a model returns is validated against this before it is used.
 */

export const VERDICT_RELATIONSHIPS = ['exact', 'equivalent', 'comparable', 'not_match'] as const
export type VerdictRelationship = (typeof VERDICT_RELATIONSHIPS)[number]

const MAX_RATIONALE = 2_000
const MAX_DIFFERENCES = 12
const MAX_DIFFERENCE = 300
const MAX_PACK_COUNT = 1_000

const sizeRead = z.enum(KNOWN_SIZES).nullable()
const packCountRead = z.number().int().positive().max(MAX_PACK_COUNT).nullable()

export const verdictSchema = z.strictObject({
  relationship: z.enum(VERDICT_RELATIONSHIPS),
  confidence: z.number().min(0).max(1),
  source_size: sizeRead,
  target_size: sizeRead,
  source_pack_count: packCountRead,
  target_pack_count: packCountRead,
  differences: z.array(z.string().min(1).max(MAX_DIFFERENCE)).max(MAX_DIFFERENCES),
  rationale: z.string().min(1).max(MAX_RATIONALE),
})
export type Verdict = z.infer<typeof verdictSchema>
