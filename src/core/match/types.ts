import type { PerformanceTier } from '../normalize/types'
import type { ProfileId } from '../profiles/types'

/**
 * The matching engine's vocabulary (design doc 7). A match pairs one of our
 * products (the source) with one of a competitor's (the target). The engine
 * is pure: the same products and settings always give the same proposals.
 */

/**
 * Bump when a rule, a confidence or the blocking changes: every pair is then proposed afresh.
 * 2: a product whose brand is not known is no longer offered as a comparable of "another brand".
 * Not bumped on 4 December 2026, when the rules learned the other profiles: for batteries nothing
 * changed, and no other profile had a pair yet.
 */
export const MATCH_ALGORITHM_VERSION = 2

export const MATCH_RULES = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7'] as const
export type MatchRule = (typeof MATCH_RULES)[number]

/** What a pair is, as the rules see it. `undetermined` is a pair the rules cannot settle (R5). */
export type ProposedType = 'exact' | 'equivalent' | 'comparable' | 'undetermined'
export type RuleMethod = 'upc' | 'brand_model' | 'attributes'

/** What a person may approve a pair as. */
export const REVIEW_TYPES = ['exact', 'equivalent', 'comparable'] as const

/** Why a rule's result is not accepted without a person looking. */
export const RULE_REVIEW_REASONS = ['normalization_conflict', 'attribute_conflict', 'assumed_pack_count'] as const
export type RuleReviewReason = (typeof RULE_REVIEW_REASONS)[number]

/**
 * The normalized attributes matching reads. Null on a candidate that was never normalized. The three keys
 * hold a battery's size, chemistry and whether it recharges, or another profile's own three keys under the
 * same names (`src/core/profiles/types.ts`); `unknown` is a value nothing pairs on.
 */
export type MatchAttributes = Readonly<{
  size: string
  chemistry: string
  rechargeable: string
  packCount: number | null
  /** The pack count is the "1" assumed when no source stated one. */
  isPackAssumed: boolean
  productLine: string | null
  tier: PerformanceTier
  /** Two sources disagreed on size, chemistry or pack count. */
  hasConflict: boolean
}>

export type MatchCandidate = Readonly<{
  id: number
  /** The profile that read the product (`src/core/profiles`). Absent means batteries, the profile every product had before there were others. */
  profile?: ProfileId
  /** The normalized brand key, or null when unknown. */
  brand: string | null
  /** The normalized model number, or null. */
  model: string | null
  /** GTIN-14, or null. */
  upc: string | null
  isActive: boolean
  isThirdParty: boolean
  inScope: boolean
  /** Size, chemistry, rechargeable and pack count are all known. */
  isComplete: boolean
  attributes: MatchAttributes | null
}>

/** One side's values in a pair, kept as the evidence for the match. */
export type EvidenceSide = Readonly<{
  brand: string | null
  model: string | null
  upc: string | null
  in_scope: boolean
  size: string
  chemistry: string
  rechargeable: string
  pack_count: number | null
  pack_assumed: boolean
  product_line: string | null
  tier: PerformanceTier
  has_conflict: boolean
}>

export type Proposal = Readonly<{
  sourceId: number
  targetId: number
  rule: MatchRule
  matchType: ProposedType
  confidence: number
  method: RuleMethod
  /** The competitor's pack size divided by ours, in basis points. Null when either is unknown. */
  packRatioBps: number | null
  /** Set when the pair must be looked at by a person whatever the rule said. */
  reviewReason: RuleReviewReason | null
  /** R5: the rules cannot say what the pair is. */
  needsAdjudication: boolean
  source: EvidenceSide
  target: EvidenceSide
}>

export type MatchSettings = Readonly<{
  /** The probability that the rule's type is right, per accepting rule. */
  confidence: Readonly<{ R1: number; R2: number; R3: number; R4: number; R6: number; R7: number }>
  /** At most this many `comparable` targets are kept per source. */
  comparableFanOut: number
}>
