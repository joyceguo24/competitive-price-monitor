/**
 * Which products get this run's product calls first. A run may make only a
 * few (the monthly budget is small), and a product call is the one source
 * of a specification table. So a compared product the normalizer could not
 * complete from its title goes before the rest; the rest keep the order the
 * search showed them in.
 */

export type DetailCandidate = Readonly<{
  externalId: string
  /** What is on file for the product, or null when the search showed it for the first time. */
  known: Readonly<{ inScope: boolean | null; attributesComplete: boolean }> | null
}>

const hasGap = (candidate: DetailCandidate): boolean => candidate.known?.inScope === true && !candidate.known.attributesComplete

export function orderDetailCandidates<T extends DetailCandidate>(candidates: readonly T[]): readonly T[] {
  return [...candidates.filter(hasGap), ...candidates.filter((candidate) => !hasGap(candidate))]
}
