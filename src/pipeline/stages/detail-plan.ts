/**
 * Which products get this run's product calls first. A run may make only a
 * few (the monthly budget is small), and a product call is the one source
 * of a specification table, and of a brand the search left out. So a
 * compared product the normalizer could not complete from its title goes
 * first, then one with no known brand (matching pairs it with nothing); the
 * rest keep the order the search showed them in. A missing attribute keeps
 * the first place, so that listings without a brand cannot push it back.
 */

export type DetailCandidate = Readonly<{
  externalId: string
  /** What is on file for the product, or null when the search showed it for the first time. */
  known: Readonly<{ inScope: boolean | null; attributesComplete: boolean; brandNorm: string | null }> | null
}>

const isCompared = (candidate: DetailCandidate): boolean => candidate.known?.inScope === true
const lacksAttribute = (candidate: DetailCandidate): boolean => isCompared(candidate) && candidate.known?.attributesComplete === false
const lacksBrand = (candidate: DetailCandidate): boolean => isCompared(candidate) && candidate.known?.brandNorm === null

/** First a missing attribute, then a missing brand alone, then everything else. */
const GROUPS = [0, 1, 2] as const
const groupOf = (candidate: DetailCandidate): (typeof GROUPS)[number] => (lacksAttribute(candidate) ? 0 : lacksBrand(candidate) ? 1 : 2)

export function orderDetailCandidates<T extends DetailCandidate>(candidates: readonly T[]): readonly T[] {
  return GROUPS.flatMap((group) => candidates.filter((candidate) => groupOf(candidate) === group))
}
