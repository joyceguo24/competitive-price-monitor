import type { ObservationView } from './types'

/**
 * Which observation stands for a product, and whether its price may be used
 * (design doc 9.1).
 */

/**
 * The newest observation. When the same run also read the product's own
 * page, that reading is preferred to the one from a results list: it is the
 * fuller of the two.
 */
export function currentObservation(observations: readonly ObservationView[]): ObservationView | null {
  const newestFirst = [...observations].sort((left, right) => right.observedAt - left.observedAt || right.id - left.id)
  const newest = newestFirst[0]
  if (newest === undefined) return null
  if (newest.pipelineRunId === null) return newest
  return newestFirst.find((observation) => observation.pipelineRunId === newest.pipelineRunId && observation.pageKind === 'detail') ?? newest
}

export type PriceProblem = 'missing' | 'not_ok' | 'other_store' | 'stale'

type Freshness = Readonly<{ asOf: number; maxAgeMs: number }>

/** Why this price may not be used, or null when it may. A pinned store that the observation does not name is another store. */
export function priceProblem(observation: ObservationView | null, pinnedStoreId: string | null, freshness: Freshness): PriceProblem | null {
  if (observation === null) return 'missing'
  if (observation.priceStatus !== 'ok' || observation.priceCents === null || observation.priceCents <= 0) return 'not_ok'
  if (pinnedStoreId !== null && observation.storeId !== pinnedStoreId) return 'other_store'
  if (freshness.asOf - observation.observedAt > freshness.maxAgeMs) return 'stale'
  return null
}

/** The price a product normally sells at: its regular price while it is on promotion, when the source gave one. */
export function referencePriceCents(observation: ObservationView): number | null {
  return observation.isPromo && observation.regularPriceCents !== null && observation.regularPriceCents > 0 ? observation.regularPriceCents : observation.priceCents
}
