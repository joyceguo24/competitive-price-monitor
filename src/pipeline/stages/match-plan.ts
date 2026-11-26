import { decisionBasisOf, isSameBasis } from '@/core/match/outcome'
import type { EvidenceSide } from '@/core/match/types'
import { matchEvidenceSchema, readJsonColumn } from '@/db/json-columns'
import { isDecided, isSameProposal, type Match, type ProposedMatch } from '@/db/repositories/matches'

/**
 * What one matching run has to write (design doc 7.4), worked out before
 * anything is written: the pairs that are new or changed, the pairs the
 * matching no longer produces, and the decided pairs to look at again.
 * Everything else is left alone, so a run over unchanged products writes
 * nothing.
 */

/** A product as this run read it. `evidence` is what the rules read; `isActive` is false for a delisted product. */
export type EvaluatedProduct = Readonly<{ isActive: boolean; evidence: EvidenceSide }>

/** A stored pair as the plan read it. A write to it is refused if the row has changed since. */
export type SeenMatch = Readonly<{ id: number; updatedAt: number }>
const seen = (match: Match): SeenMatch => ({ id: match.id, updatedAt: match.updatedAt })

export type WritePlan = Readonly<{
  /** New pairs and pairs whose stored result differs. */
  toWrite: readonly ProposedMatch[]
  /** Run-written pairs that are no longer produced. */
  toSupersede: readonly SeenMatch[]
  /** Decided pairs where a value the decision rested on has changed. */
  toRecheck: readonly SeenMatch[]
  unchanged: number
  /** Pairs the run would have rewritten had a person not decided them. */
  decisionsKept: number
}>

const pairKey = (sourceProductId: number, targetProductId: number): string => `${sourceProductId}:${targetProductId}`

/**
 * A product that is delisted (or was not read at all) keeps its matches: it
 * may only be out of stock for a while, and its last prices stay explainable.
 * A product still on sale that no rule pairs any more does lose its pair.
 */
const wasEvaluated = (match: Match, evaluated: ReadonlyMap<number, EvaluatedProduct>): boolean =>
  evaluated.get(match.sourceProductId)?.isActive === true && evaluated.get(match.targetProductId)?.isActive === true

function restsOnChangedValues(match: Match, evaluated: ReadonlyMap<number, EvaluatedProduct>): boolean {
  const decidedOn = readJsonColumn(matchEvidenceSchema, match.evidence)?.decided_on ?? null
  const [source, target] = [evaluated.get(match.sourceProductId), evaluated.get(match.targetProductId)]
  if (decidedOn === null || source === undefined || target === undefined) return false
  return !isSameBasis(decidedOn.source, decisionBasisOf(source.evidence)) || !isSameBasis(decidedOn.target, decisionBasisOf(target.evidence))
}

export function planWrites(proposed: readonly ProposedMatch[], existing: readonly Match[], evaluated: ReadonlyMap<number, EvaluatedProduct>): WritePlan {
  const stored = new Map(existing.map((match) => [pairKey(match.sourceProductId, match.targetProductId), match]))
  const produced = new Set(proposed.map((match) => pairKey(match.sourceProductId, match.targetProductId)))
  const storedFor = (match: ProposedMatch): Match | undefined => stored.get(pairKey(match.sourceProductId, match.targetProductId))
  const fresh = proposed.filter((match) => {
    const current = storedFor(match)
    return current === undefined || (!isDecided(current) && !isSameProposal(current, match))
  })
  const decisionsKept = proposed.filter((match) => {
    const current = storedFor(match)
    return current !== undefined && isDecided(current)
  }).length
  const gone = existing.filter(
    (match) => !produced.has(pairKey(match.sourceProductId, match.targetProductId)) && !isDecided(match) && match.status !== 'superseded' && wasEvaluated(match, evaluated),
  )
  const stale = existing.filter((match) => isDecided(match) && !match.needsRecheck && restsOnChangedValues(match, evaluated))
  return {
    toWrite: fresh,
    toSupersede: gone.map(seen),
    toRecheck: stale.map(seen),
    unchanged: proposed.length - fresh.length - decisionsKept,
    decisionsKept,
  }
}
