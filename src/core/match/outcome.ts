import { createHash } from 'node:crypto'
import type { Verdict } from './verdict'
import type { EvidenceSide, Proposal, ProposedType, RuleMethod, RuleReviewReason } from './types'

/**
 * What becomes of a proposal (design doc 7.2, step 6, and 8). A rule's result
 * is accepted unless something about the pair forces a person to look. A pair
 * the rules could not settle (R5) takes the adjudicator's verdict when it is
 * confident, and goes to a person otherwise. The adjudicator can never create
 * a pair: it only ever speaks about one the blocking already let through.
 */

/** Why the adjudicator gave no verdict. */
export const UNAVAILABLE_REASONS = ['llm_unavailable', 'budget_exhausted', 'llm_out_of_time', 'llm_refused', 'llm_truncated', 'llm_invalid_answer', 'llm_error'] as const
export type UnavailableReason = (typeof UNAVAILABLE_REASONS)[number]

export type Adjudication = Readonly<{ kind: 'verdict'; verdict: Verdict }> | Readonly<{ kind: 'unavailable'; reason: UnavailableReason }>

export const REVIEW_REASONS = [
  'normalization_conflict',
  'attribute_conflict',
  'assumed_pack_count',
  'llm_low_confidence',
  'llm_cross_check',
  ...UNAVAILABLE_REASONS,
] as const
export type ReviewReason = (typeof REVIEW_REASONS)[number]

export type MatchOutcome = Readonly<{
  matchType: ProposedType
  confidence: number
  method: RuleMethod | 'llm'
  status: 'auto_accepted' | 'auto_rejected' | 'needs_review'
  reviewReason: ReviewReason | null
}>

const EQUAL_PACKS_BPS = 10_000

const disagrees = <T>(read: T | null, normalized: T | null): boolean => read !== null && normalized !== null && read !== normalized
/** "unknown" is the normalizer saying nothing, which nothing can disagree with. A string: another profile's key may sit here. */
const sizeOf = (side: EvidenceSide): string | null => (side.size === 'unknown' ? null : side.size)

/**
 * The adjudicator read a size or pack count that the normalizer did not,
 * called two packs of different sizes the same item, or called two packs of
 * the same size different packs. Either the normalizer or
 * the model is wrong about the product, and only a person can say which.
 */
export function contradictsNormalizer(proposal: Proposal, verdict: Verdict): boolean {
  const { source, target } = proposal
  return (
    disagrees(verdict.source_size, sizeOf(source)) ||
    disagrees(verdict.target_size, sizeOf(target)) ||
    disagrees(verdict.source_pack_count, source.pack_count) ||
    disagrees(verdict.target_pack_count, target.pack_count) ||
    (verdict.relationship === 'exact' && proposal.packRatioBps !== null && proposal.packRatioBps !== EQUAL_PACKS_BPS) ||
    (verdict.relationship === 'equivalent' && proposal.packRatioBps === EQUAL_PACKS_BPS)
  )
}

/**
 * The adjudicator called two products that carry one brand a comparable,
 * which is a product of another brand. The answer cannot be right as it
 * stands, so the pair is not stored under it: stored as "comparable", one
 * click on Approve would keep that type for two products of one brand.
 */
export const callsOneBrandAnother = (proposal: Proposal, verdict: Verdict): boolean =>
  verdict.relationship === 'comparable' && proposal.source.brand !== null && proposal.source.brand === proposal.target.brand

/**
 * The verdict does not fit its own readings: a match of any kind between two
 * sizes, "the same item" for two pack counts it read as different, or
 * "another pack size" for two it read as equal. This is checked on what the
 * model read, so it holds even where the normalizer has no value to compare.
 */
export function contradictsItself(verdict: Verdict): boolean {
  if (verdict.relationship === 'not_match') return false
  const [sizes, packs] = [[verdict.source_size, verdict.target_size], [verdict.source_pack_count, verdict.target_pack_count]]
  const differ = <T>([left, right]: readonly (T | null)[]): boolean => left !== null && right !== null && left !== right
  const equal = <T>([left, right]: readonly (T | null)[]): boolean => left !== null && right !== null && left === right
  return differ(sizes) || (verdict.relationship === 'exact' && differ(packs)) || (verdict.relationship === 'equivalent' && equal(packs))
}

/**
 * The adjudicator left out a size or a pack count. A verdict settles a pair
 * without a person only when all four of its readings are there to be checked
 * against the normalizer's: an answer that reads nothing cannot be checked,
 * and listing text written to mislead the model would produce exactly that.
 */
export const leavesReadingOut = (verdict: Verdict): boolean =>
  verdict.source_size === null || verdict.target_size === null || verdict.source_pack_count === null || verdict.target_pack_count === null

const forRule = (proposal: Proposal, reviewReason: RuleReviewReason | null): MatchOutcome => ({
  matchType: proposal.matchType,
  confidence: proposal.confidence,
  method: proposal.method,
  status: reviewReason === null ? 'auto_accepted' : 'needs_review',
  reviewReason,
})

const undecided = (proposal: Proposal, reviewReason: ReviewReason): MatchOutcome => ({
  matchType: 'undetermined',
  confidence: 0,
  method: proposal.method,
  status: 'needs_review',
  reviewReason,
})

function forVerdict(proposal: Proposal, verdict: Verdict, minAutoConfidence: number): MatchOutcome {
  const matchType = verdict.relationship === 'not_match' ? 'undetermined' : verdict.relationship
  const said = { matchType, confidence: verdict.confidence, method: 'llm' } as const
  const review = (reviewReason: ReviewReason): MatchOutcome => ({ ...said, status: 'needs_review', reviewReason })
  // What the model said is kept as evidence; the pair itself stays undetermined, for a person to name its type.
  if (callsOneBrandAnother(proposal, verdict)) return { ...review('llm_cross_check'), matchType: 'undetermined' }
  if (contradictsNormalizer(proposal, verdict) || contradictsItself(verdict) || leavesReadingOut(verdict)) return review('llm_cross_check')
  // Below the bar the verdict settles nothing: the pair stays undetermined, with what the model said kept as evidence.
  if (verdict.confidence < minAutoConfidence) return { ...review('llm_low_confidence'), matchType: 'undetermined' }
  // A pair that was flagged is doubtful whichever way the verdict went: a person looks.
  if (proposal.reviewReason !== null) return review(proposal.reviewReason)
  return { ...said, status: verdict.relationship === 'not_match' ? 'auto_rejected' : 'auto_accepted', reviewReason: null }
}

/**
 * The stored result for a proposal. `adjudication` is what the adjudicator
 * returned for a pair that needed it, and is ignored for any other pair.
 */
export function resolveOutcome(proposal: Proposal, adjudication: Adjudication | null, minAutoConfidence: number): MatchOutcome {
  if (!proposal.needsAdjudication) return forRule(proposal, proposal.reviewReason)
  if (adjudication === null) return undecided(proposal, 'llm_unavailable')
  if (adjudication.kind === 'unavailable') return undecided(proposal, adjudication.reason)
  return forVerdict(proposal, adjudication.verdict, minAutoConfidence)
}

/** The values a person's decision rests on. If any of them changes later, the decision must be looked at again. */
export type DecisionBasis = Readonly<Pick<EvidenceSide, 'brand' | 'size' | 'chemistry' | 'pack_count' | 'product_line'>>

export const decisionBasisOf = (side: EvidenceSide): DecisionBasis => ({
  brand: side.brand,
  size: side.size,
  chemistry: side.chemistry,
  pack_count: side.pack_count,
  product_line: side.product_line,
})

/**
 * Both sides' bases as one short key, to tell whether a pair still rests on
 * what a person was shown. A hash, so its length does not depend on the
 * product text: a brand of any length still gives a key a form can carry.
 */
export const basisKeyOf = (source: EvidenceSide, target: EvidenceSide): string =>
  createHash('sha256')
    .update(JSON.stringify([decisionBasisOf(source), decisionBasisOf(target)].map((basis) => [basis.brand, basis.size, basis.chemistry, basis.pack_count, basis.product_line])), 'utf8')
    .digest('hex')

export const isSameBasis = (left: DecisionBasis, right: DecisionBasis): boolean =>
  left.brand === right.brand &&
  left.size === right.size &&
  left.chemistry === right.chemistry &&
  left.pack_count === right.pack_count &&
  left.product_line === right.product_line
