import { attributeRule, identifierRule, isBlockable, isMatchable, passesBlocking, propose } from './rules'
import type { MatchCandidate, MatchSettings, Proposal } from './types'

/**
 * Proposes every match between our products and one competitor's (design doc
 * 7.2). Identifier rules run first, over every product on sale, whether or not
 * it is in scope (a pair with one side set aside shows a normalizing mistake). The attribute rules then run on what is left, inside the blocking
 * constraints, and cross-brand `comparable` pairs are cut to the best few per
 * source: without the cut every AA alkaline pairs with every other brand's.
 */

const pairKey = (sourceId: number, targetId: number): string => `${sourceId}:${targetId}`

function identifierProposals(sources: readonly MatchCandidate[], targets: readonly MatchCandidate[], settings: MatchSettings): readonly Proposal[] {
  return sources.flatMap((source) =>
    targets.flatMap((target) => {
      // Two products that are both set aside are not compared at all, so pairing them would only fill the review queue.
      if (!source.inScope && !target.inScope) return []
      const rule = identifierRule(source, target)
      return rule === null ? [] : [propose(rule, source, target, settings)]
    }),
  )
}

/** How far apart two pack sizes are, whichever is larger. Unknown is furthest. */
const packDistance = (proposal: Proposal): number =>
  proposal.packRatioBps === null ? Number.POSITIVE_INFINITY : Math.abs(Math.log(proposal.packRatioBps / 10_000))

/** Same tier first, then the closest pack size, then the lower product id so the order never depends on input order. */
const byComparableRank = (left: Proposal, right: Proposal): number =>
  Number(left.rule !== 'R6') - Number(right.rule !== 'R6') || packDistance(left) - packDistance(right) || left.targetId - right.targetId

function attributeProposals(source: MatchCandidate, targets: readonly MatchCandidate[], taken: ReadonlySet<string>, settings: MatchSettings): readonly Proposal[] {
  const proposals = targets.flatMap((target) => {
    if (taken.has(pairKey(source.id, target.id)) || !passesBlocking(source, target)) return []
    const rule = attributeRule(source, target)
    return rule === null ? [] : [propose(rule, source, target, settings)]
  })
  const comparable = proposals.filter((proposal) => proposal.matchType === 'comparable').toSorted(byComparableRank)
  return [...proposals.filter((proposal) => proposal.matchType !== 'comparable'), ...comparable.slice(0, settings.comparableFanOut)]
}

export function proposeMatches(sources: readonly MatchCandidate[], targets: readonly MatchCandidate[], settings: MatchSettings): readonly Proposal[] {
  const [ours, theirs] = [sources.filter(isMatchable), targets.filter(isMatchable)]
  const byIdentifier = identifierProposals(ours, theirs, settings)
  const taken = new Set(byIdentifier.map((proposal) => pairKey(proposal.sourceId, proposal.targetId)))
  const blockable = theirs.filter(isBlockable)
  const byAttributes = ours.filter(isBlockable).flatMap((source) => attributeProposals(source, blockable, taken, settings))
  return [...byIdentifier, ...byAttributes].toSorted((left, right) => left.sourceId - right.sourceId || left.targetId - right.targetId)
}
