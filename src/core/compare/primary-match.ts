import type { Availability } from '../prices/price-fact'
import { currentObservation, priceProblem, type PriceProblem } from './observation'
import { equivalentPriceCents } from './price-math'
import type { AcceptedMatch, CompareSettings, ComparedMatchType, ExclusionReason, ObservationView } from './types'

/**
 * Which accepted match stands for a product at a competitor (design doc 9.2).
 *
 * A match that can be compared comes before one that cannot. Then: the same
 * item before another pack size before a similar product; a listing stocked
 * at the store before one whose stock is unknown before one out of stock;
 * the pack size closest to ours; the higher confidence; the lower price; the
 * lower product id. When no match can be compared, the best one by the same
 * order is kept on the row with its reason, so the row can still be traced.
 */

export type AssessedMatch = Readonly<{
  match: AcceptedMatch
  observation: ObservationView | null
  /** The competitor's price, when its observation may be used. */
  priceCents: number | null
  /** The pack sizes the arithmetic uses. Null when the price cannot be converted. */
  packs: Readonly<{ ours: number; theirs: number }> | null
  equivCents: number | null
  /** Why this match cannot be compared. Null when it can. */
  problem: ExclusionReason | null
}>

const COMPETITOR_PRICE_PROBLEM: Readonly<Record<PriceProblem, ExclusionReason>> = {
  missing: 'competitor_price_missing',
  not_ok: 'competitor_price_not_ok',
  other_store: 'competitor_other_store',
  stale: 'competitor_price_stale',
}

const TYPE_RANK: Readonly<Record<ComparedMatchType, number>> = { exact: 0, equivalent: 1, comparable: 2 }
const STOCK_RANK: Readonly<Record<Availability, number>> = { in_stock: 0, limited: 0, unknown: 1, out_of_stock: 2 }
const NEVER_OBSERVED_RANK = 3
const FULL_CONFIDENCE = 1

/** A person's approval counts as full confidence, whatever number the row stores. */
export function effectiveConfidence(status: string | null, confidence: number | null): number {
  return status === 'approved' ? FULL_CONFIDENCE : (confidence ?? 0)
}

/** A same-item match is the same pack by definition, so an unread pack size does not stop it. */
function packsOf(match: AcceptedMatch, ourPackCount: number | null): AssessedMatch['packs'] {
  if (ourPackCount !== null && match.targetPackCount !== null) return { ours: ourPackCount, theirs: match.targetPackCount }
  return match.matchType === 'exact' ? { ours: 1, theirs: 1 } : null
}

type OurSide = Readonly<{ packCount: number | null; /** Our observation, when its price may be used. */ observation: ObservationView | null }>

function problemOf(assessed: Omit<AssessedMatch, 'problem'>, priceIssue: PriceProblem | null, ours: OurSide, settings: CompareSettings): ExclusionReason | null {
  const { match, observation, packs, equivCents } = assessed
  if (!match.isTargetActive) return 'target_delisted'
  if (match.isTargetThirdParty) return 'third_party_seller'
  if (priceIssue !== null) return COMPETITOR_PRICE_PROBLEM[priceIssue]
  if (packs === null) return 'pack_count_unknown'
  if (equivCents === null || equivCents <= 0) return 'competitor_price_not_ok'
  const isTooFarApart = ours.observation !== null && observation !== null && Math.abs(ours.observation.observedAt - observation.observedAt) > settings.maxPairGapMs
  return isTooFarApart ? 'prices_too_far_apart' : null
}

export function assessMatch(match: AcceptedMatch, ours: OurSide, settings: CompareSettings): AssessedMatch {
  const observation = currentObservation(match.observations)
  const priceIssue = priceProblem(observation, settings.competitorStoreId, settings)
  const priceCents = priceIssue === null ? (observation?.priceCents ?? null) : null
  const packs = packsOf(match, ours.packCount)
  const equivCents = priceCents !== null && packs !== null ? equivalentPriceCents(priceCents, packs.ours, packs.theirs) : null
  const assessed = { match, observation, priceCents, packs, equivCents }
  return { ...assessed, problem: problemOf(assessed, priceIssue, ours, settings) }
}

const stockRank = (assessed: AssessedMatch): number => (assessed.observation === null ? NEVER_OBSERVED_RANK : STOCK_RANK[assessed.observation.availability])

/** Larger pack ÷ smaller pack, compared by cross-multiplication. Negative when `left` is the closer to our pack size. */
function byPackCloseness(left: AssessedMatch, right: AssessedMatch): number {
  if (left.packs === null || right.packs === null) return Number(left.packs === null) - Number(right.packs === null)
  const spread = (packs: NonNullable<AssessedMatch['packs']>): readonly [number, number] => [Math.max(packs.ours, packs.theirs), Math.min(packs.ours, packs.theirs)]
  const [leftLarger, leftSmaller] = spread(left.packs)
  const [rightLarger, rightSmaller] = spread(right.packs)
  return leftLarger * rightSmaller - rightLarger * leftSmaller
}

function byPrice(left: AssessedMatch, right: AssessedMatch): number {
  if (left.equivCents === null || right.equivCents === null) return Number(left.equivCents === null) - Number(right.equivCents === null)
  return left.equivCents - right.equivCents
}

/** The order of preference. The first match after sorting stands for the product. */
export function byPreference(left: AssessedMatch, right: AssessedMatch): number {
  return (
    Number(left.problem !== null) - Number(right.problem !== null) ||
    TYPE_RANK[left.match.matchType] - TYPE_RANK[right.match.matchType] ||
    stockRank(left) - stockRank(right) ||
    byPackCloseness(left, right) ||
    effectiveConfidence(right.match.status, right.match.confidence) - effectiveConfidence(left.match.status, left.match.confidence) ||
    byPrice(left, right) ||
    left.match.targetProductId - right.match.targetProductId
  )
}
