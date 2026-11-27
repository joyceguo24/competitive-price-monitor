import { currentObservation, priceProblem, referencePriceCents, type PriceProblem } from './observation'
import { findOutlier, type PackPrice } from './outlier'
import { assessMatch, byPreference, type AssessedMatch } from './primary-match'
import { isPackRatioWithin, packRatioBps, priceGap, type Gap } from './price-math'
import { COMPARISON_FLAGS, type AcceptedMatch, type CompareSettings, type ComparisonDetails, type ComparisonDraft, type ComparisonFlag, type ExclusionReason, type ObservationView, type OutlierFinding, type SelfSide } from './types'

/**
 * One product of ours against one competitor (design doc 9): which match
 * stands for it, whether the two prices may be compared, and the gap.
 *
 * Every product gets a row. One that cannot be compared says why and still
 * names the observations and the match it would have used, so nothing drops
 * out without a word.
 */

const SELF_PRICE_PROBLEM: Readonly<Record<PriceProblem, ExclusionReason>> = {
  missing: 'self_price_missing',
  not_ok: 'self_price_not_ok',
  other_store: 'self_other_store',
  stale: 'self_price_stale',
}

const NO_MATCH = {
  matchId: null,
  matchType: null,
  matchConfidence: null,
  matchStatus: null,
  packRatioBps: null,
  competitorObservationId: null,
  competitorPriceCents: null,
  competitorEquivPriceCents: null,
  gapCents: null,
  gapBps: null,
} as const

/** A match that could take part in the outlier check: the same product, a price that may be used, a pack size that was read. */
function packPriceOf(assessed: AssessedMatch): PackPrice | null {
  const { match, observation, priceCents } = assessed
  if (match.matchType === 'comparable' || !match.isTargetActive || match.isTargetThirdParty) return null
  if (observation === null || priceCents === null || match.targetPackCount === null) return null
  const reference = referencePriceCents(observation)
  return reference === null ? null : { priceCents: reference, packCount: match.targetPackCount }
}

function outlierOf(best: AssessedMatch, others: readonly AssessedMatch[], settings: CompareSettings): OutlierFinding | null {
  const subject = packPriceOf(best)
  if (subject === null) return null
  return findOutlier(subject, others.flatMap((other) => packPriceOf(other) ?? []), settings.outlier)
}

/** Shown, but outside the KPI population. */
function displayOnlyReason(best: AssessedMatch, settings: CompareSettings): ExclusionReason | null {
  if (best.match.matchType === 'comparable') return 'comparable_only'
  return best.packs !== null && !isPackRatioWithin(best.packs.ours, best.packs.theirs, settings.packRatioBps) ? 'pack_ratio_out_of_bounds' : null
}

function flagsOf(usableSelf: ObservationView | null, best: AssessedMatch | null, outlier: OutlierFinding | null): readonly ComparisonFlag[] {
  const theirs = best !== null && best.priceCents !== null ? best.observation : null
  const raised = new Set<ComparisonFlag>([
    ...(theirs?.isPromo === true ? (['competitor_promo'] as const) : []),
    ...(usableSelf?.isPromo === true ? (['self_promo'] as const) : []),
    ...(theirs?.availability === 'unknown' ? (['competitor_stock_unknown'] as const) : []),
    ...(theirs?.availability === 'out_of_stock' ? (['competitor_out_of_stock'] as const) : []),
    ...(outlier !== null ? (['price_outlier'] as const) : []),
  ])
  return COMPARISON_FLAGS.filter((flag) => raised.has(flag))
}

function detailsOf(usableSelf: ObservationView | null, best: AssessedMatch | null, outlier: OutlierFinding | null, acceptedMatches: number): ComparisonDetails {
  const theirs = best?.observation ?? null
  return {
    flags: flagsOf(usableSelf, best, outlier),
    competitorAvailability: theirs?.availability ?? null,
    competitorRegularPriceCents: theirs !== null && best?.priceCents != null && theirs.isPromo ? theirs.regularPriceCents : null,
    outlier,
    acceptedMatches,
  }
}

export function compareProduct(self: SelfSide, matches: readonly AcceptedMatch[], settings: CompareSettings): ComparisonDraft {
  const selfObservation = currentObservation(self.observations)
  const selfIssue = priceProblem(selfObservation, settings.selfStoreId, settings)
  const usableSelf = selfIssue === null ? selfObservation : null
  const ourPart = { sourceProductId: self.productId, selfObservationId: selfObservation?.id ?? null, selfPriceCents: usableSelf?.priceCents ?? null }
  const ranked = matches.map((match) => assessMatch(match, { packCount: self.packCount, observation: usableSelf }, settings)).sort(byPreference)
  const best = ranked[0]
  if (best === undefined) {
    return { ...ourPart, ...NO_MATCH, position: 'not_comparable', exclusionReason: 'no_match', details: detailsOf(usableSelf, null, null, 0) }
  }
  const blocking = (selfIssue === null ? null : SELF_PRICE_PROBLEM[selfIssue]) ?? best.problem
  const gap: Gap | null = blocking === null && ourPart.selfPriceCents !== null && best.equivCents !== null ? priceGap(ourPart.selfPriceCents, best.equivCents, settings.parityBps) : null
  const outlier = gap === null ? null : outlierOf(best, ranked.slice(1), settings)
  return {
    ...ourPart,
    matchId: best.match.matchId,
    matchType: best.match.matchType,
    matchConfidence: best.match.confidence,
    matchStatus: best.match.status,
    packRatioBps: best.packs === null ? null : packRatioBps(best.packs.ours, best.packs.theirs),
    competitorObservationId: best.observation?.id ?? null,
    competitorPriceCents: best.priceCents,
    competitorEquivPriceCents: best.equivCents !== null && best.equivCents > 0 ? best.equivCents : null,
    gapCents: gap?.gapCents ?? null,
    gapBps: gap?.gapBps ?? null,
    position: gap?.position ?? 'not_comparable',
    exclusionReason: blocking ?? displayOnlyReason(best, settings),
    details: detailsOf(usableSelf, best, outlier, matches.length),
  }
}
