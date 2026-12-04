import { categoryProfile } from '../profiles/registry'
import type { ProfileId } from '../profiles/types'
import type { EvidenceSide, MatchAttributes, MatchCandidate, MatchRule, MatchSettings, Proposal, RuleReviewReason } from './types'

/**
 * The rules for one pair (design doc 7.2). Identifier rules (R1, R2) need no
 * attributes and apply to any pair of products. Attribute rules (R3 to R7)
 * apply only to a pair that passed blocking. Unknown never equals anything,
 * and is never taken to differ from anything.
 */

const BPS = 10_000

const UNKNOWN_ATTRIBUTES: MatchAttributes = {
  size: 'unknown',
  chemistry: 'unknown',
  rechargeable: 'unknown',
  packCount: null,
  isPackAssumed: false,
  productLine: null,
  tier: 'unknown',
  hasConflict: false,
}

const attributesOf = (candidate: MatchCandidate): MatchAttributes => candidate.attributes ?? UNKNOWN_ATTRIBUTES

export const evidenceOf = (candidate: MatchCandidate): EvidenceSide => {
  const attributes = attributesOf(candidate)
  return {
    brand: candidate.brand,
    model: candidate.model,
    upc: candidate.upc,
    in_scope: candidate.inScope,
    size: attributes.size,
    chemistry: attributes.chemistry,
    rechargeable: attributes.rechargeable,
    pack_count: attributes.packCount,
    pack_assumed: attributes.isPackAssumed,
    product_line: attributes.productLine,
    tier: attributes.tier,
    has_conflict: attributes.hasConflict,
  }
}

/** Whether two readings of one product are the same in everything the rules read. */
export const isSameSide = (left: EvidenceSide, right: EvidenceSide): boolean => (Object.keys(left) as (keyof EvidenceSide)[]).every((key) => left[key] === right[key])

const bothEqual = <T>(left: T | null, right: T | null): boolean => left !== null && right !== null && left === right
/** `multiple` and `other` name no one size, so two of them are not known to be the same. */
const NOT_A_VALUE: ReadonlySet<string> = new Set(['unknown', 'multiple', 'other'])
const knownAndEqual = (left: string, right: string): boolean => !NOT_A_VALUE.has(left) && left === right
const knownAndDifferent = (left: string, right: string): boolean => !NOT_A_VALUE.has(left) && !NOT_A_VALUE.has(right) && left !== right

const profileOf = (candidate: MatchCandidate): ProfileId => candidate.profile ?? 'batteries'

/**
 * Whether one brand's product line, with every key and the pack count equal,
 * names one item: so for batteries, trash bags and bulbs. A power tool line
 * holds many tools of a kind, so there only a barcode or a model number
 * makes the same item, and the attributes make a comparable at most.
 */
const lineIdentifiesItem = (candidate: MatchCandidate): boolean => {
  const profile = profileOf(candidate)
  return profile === 'batteries' || categoryProfile(profile).lineIdentifiesItem
}

export const packRatioBps = (source: MatchCandidate, target: MatchCandidate): number | null => {
  const [ours, theirs] = [attributesOf(source).packCount, attributesOf(target).packCount]
  return ours === null || theirs === null ? null : Math.round((theirs * BPS) / ours)
}

const packsDiffer = (source: MatchCandidate, target: MatchCandidate): boolean => {
  const [ours, theirs] = [attributesOf(source).packCount, attributesOf(target).packCount]
  return ours !== null && theirs !== null && ours !== theirs
}

/** Eligible for any rule at all: on sale, and sold by the retailer itself as far as is known. */
export const isMatchable = (candidate: MatchCandidate): boolean => candidate.isActive && !candidate.isThirdParty

/** Eligible for the attribute rules: every attribute blocking reads is known. */
export const isBlockable = (candidate: MatchCandidate): boolean => isMatchable(candidate) && candidate.inScope && candidate.isComplete && candidate.attributes !== null

/** The hard constraints: no attribute rule and no adjudicator verdict can pair products across them. */
export const passesBlocking = (source: MatchCandidate, target: MatchCandidate): boolean => {
  const [ours, theirs] = [attributesOf(source), attributesOf(target)]
  return knownAndEqual(ours.size, theirs.size) && knownAndEqual(ours.chemistry, theirs.chemistry) && knownAndEqual(ours.rechargeable, theirs.rechargeable)
}

/** R1 or R2, or null when the pair shares no identifier. */
export function identifierRule(source: MatchCandidate, target: MatchCandidate): 'R1' | 'R2' | null {
  if (bothEqual(source.upc, target.upc)) return 'R1'
  // One model number can cover several pack sizes; then it does not identify the item.
  if (bothEqual(source.brand, target.brand) && bothEqual(source.model, target.model) && !packsDiffer(source, target)) return 'R2'
  return null
}

/**
 * R3 to R7 for a pair that passed blocking, or null when no rule pairs them:
 * one brand with two different known lines, or a brand that is not known. A
 * product with no known brand is not known to be another brand either, so it
 * is not a comparable: it may be the very same brand.
 */
export function attributeRule(source: MatchCandidate, target: MatchCandidate): Exclude<MatchRule, 'R1' | 'R2'> | null {
  const [ours, theirs] = [attributesOf(source), attributesOf(target)]
  if (source.brand === null || target.brand === null) return null
  // One line of tools holds many tools of a kind: the same brand is a comparable, and only a model number says more.
  if (source.brand === target.brand && !lineIdentifiesItem(source)) return knownAndEqual(ours.tier, theirs.tier) ? 'R6' : 'R7'
  if (source.brand === target.brand) {
    if (ours.productLine === null || theirs.productLine === null) return 'R5'
    if (ours.productLine !== theirs.productLine) return null
    return packsDiffer(source, target) ? 'R4' : 'R3'
  }
  return knownAndEqual(ours.tier, theirs.tier) ? 'R6' : 'R7'
}

/**
 * Identifiers say the two are one item. For a battery, a different or unknown
 * size, chemistry or pack count, or either product set aside, means one of
 * them is normalized wrongly: a person must look. Another profile's reader
 * knows less from a title (a tool's title need not name its voltage), so
 * there only a value read differently on each side contradicts the barcode
 * or the model number.
 */
function contradictsIdentifier(source: MatchCandidate, target: MatchCandidate): boolean {
  const [ours, theirs] = [attributesOf(source), attributesOf(target)]
  if (!source.inScope || !target.inScope) return true
  if (profileOf(source) === 'batteries' || profileOf(target) === 'batteries') {
    return !(knownAndEqual(ours.size, theirs.size) && knownAndEqual(ours.chemistry, theirs.chemistry) && bothEqual(ours.packCount, theirs.packCount))
  }
  const packsRead = ours.packCount !== null && theirs.packCount !== null
  return (
    knownAndDifferent(ours.size, theirs.size) ||
    knownAndDifferent(ours.chemistry, theirs.chemistry) ||
    knownAndDifferent(ours.rechargeable, theirs.rechargeable) ||
    !packsRead ||
    ours.packCount !== theirs.packCount
  )
}

function reviewReasonOf(rule: MatchRule, source: MatchCandidate, target: MatchCandidate): RuleReviewReason | null {
  const [ours, theirs] = [attributesOf(source), attributesOf(target)]
  if ((rule === 'R1' || rule === 'R2') && contradictsIdentifier(source, target)) return 'normalization_conflict'
  if (ours.hasConflict || theirs.hasConflict) return 'attribute_conflict'
  if (ours.isPackAssumed || theirs.isPackAssumed) return 'assumed_pack_count'
  return null
}

const RESULTS = {
  R1: { matchType: 'exact', method: 'upc' },
  R2: { matchType: 'exact', method: 'brand_model' },
  R3: { matchType: 'exact', method: 'attributes' },
  R4: { matchType: 'equivalent', method: 'attributes' },
  R5: { matchType: 'undetermined', method: 'attributes' },
  R6: { matchType: 'comparable', method: 'attributes' },
  R7: { matchType: 'comparable', method: 'attributes' },
} as const satisfies Record<MatchRule, Pick<Proposal, 'matchType' | 'method'>>

/** The proposal a rule makes for a pair. */
export function propose(rule: MatchRule, source: MatchCandidate, target: MatchCandidate, settings: MatchSettings): Proposal {
  return {
    sourceId: source.id,
    targetId: target.id,
    rule,
    ...RESULTS[rule],
    // R5 settles nothing, so it claims nothing.
    confidence: rule === 'R5' ? 0 : settings.confidence[rule],
    packRatioBps: packRatioBps(source, target),
    reviewReason: reviewReasonOf(rule, source, target),
    needsAdjudication: rule === 'R5',
    source: evidenceOf(source),
    target: evidenceOf(target),
  }
}
