import { BPS_SCALE, ratioBps } from '@/core/money/money'
import type { StrategyParams } from '@/core/pricing/strategy-params'
import type { ReasonCode, StrategyType } from '@/core/pricing/types'
import type { StoredComparisonDetails } from '@/db/pricing-json'
import type { ComparisonRow } from '@/db/queries/comparison-list'
import type { RecommendationRow } from '@/db/queries/recommendation-list'
import { moneyText, percentText, signedMoneyText, signedPercentText } from '../_pricing/format'
import { withArticleFirst } from '../_profiles/articles'
import { exclusionText } from '../compare/labels'
import { MATCH_TYPE_LABELS } from '../matches/labels'

/** The sentences of a recommendation's derivation. Text only: the panel lays them out. */

type Prices = Pick<RecommendationRow, 'currentPriceCents' | 'recommendedPriceCents'>

const VERBS = { decrease: 'Cut', increase: 'Raise' } as const

/** "Cut from $10.00 to $8.99", "Hold at $10.00". */
export function outcomeText(row: Prices & Pick<RecommendationRow, 'action'>): string {
  if (row.currentPriceCents === null) return 'Hold: there is no usable price of ours to change'
  if (row.action === 'hold' || row.recommendedPriceCents === null) return `Hold at ${moneyText(row.currentPriceCents)}`
  return `${VERBS[row.action]} from ${moneyText(row.currentPriceCents)} to ${moneyText(row.recommendedPriceCents)}`
}

const changeOf = (row: Prices): number => (row.currentPriceCents === null || row.recommendedPriceCents === null ? 0 : row.recommendedPriceCents - row.currentPriceCents)

/** "-$1.01 (-10.1%)": the change in money and as a share of the current price. Empty when the price stays. */
export function changeText(row: Prices): string {
  const change = changeOf(row)
  if (change === 0 || row.currentPriceCents === null) return ''
  return `${signedMoneyText(change)} (${signedPercentText(ratioBps(change, row.currentPriceCents))})`
}

/**
 * "-$10.10 a week: -$1.01 a pack on 10 packs a week". The units are those on
 * file now: when they no longer give the stored effect, it is stated alone.
 */
export function weeklyEffectText(row: Prices & Pick<RecommendationRow, 'estWeeklyMarginDeltaCents'>, weeklyUnits: number | null): string {
  if (row.estWeeklyMarginDeltaCents === null) return ''
  const effect = `${signedMoneyText(row.estWeeklyMarginDeltaCents)} a week`
  const change = changeOf(row)
  if (weeklyUnits === null || change * weeklyUnits !== row.estWeeklyMarginDeltaCents) return effect
  return `${effect}: ${signedMoneyText(change)} a pack on ${weeklyUnits} ${weeklyUnits === 1 ? 'pack' : 'packs'} a week`
}

const SOURCE_KINDS: readonly (readonly [prefix: string, label: string])[] = [
  ['import:', 'Price sheet'],
  ['serpapi:', 'Data API request'],
]

/** Where a price reading came from, from the name its archived response is stored under. */
export function sourceText(source: string | null): string {
  if (source === null) return 'Not recorded'
  const kind = SOURCE_KINDS.find(([prefix]) => source.startsWith(prefix))
  return kind === undefined ? source : `${kind[1]} ${source.slice(kind[0].length)}`
}

const COMPETITOR_PRICE = 'competitor’s price for our pack size'

function aimText(strategyType: StrategyType, params: StrategyParams): string {
  if (strategyType === 'beat_pct') return `${percentText(params.beat_bps)} below the ${COMPETITOR_PRICE}`
  if (strategyType === 'beat_abs') return `${moneyText(params.beat_cents)} below the ${COMPETITOR_PRICE}`
  return `The ${COMPETITOR_PRICE}`
}

const toleranceText = (tolerance: StrategyParams['dead_band']): string => `${moneyText(tolerance.min_cents)} or ${percentText(tolerance.bps)}`

/**
 * Both conditions of an ending are said. The tolerance alone would overstate it: an ending is taken only where
 * the price can rest, which is the narrower of the two with the seeded settings.
 */
function endingsText(params: StrategyParams): string {
  if (params.allowed_endings.length === 0) return 'Any'
  const endings = params.allowed_endings.map((ending) => `.${String(ending).padStart(2, '0')}`).join(' or ')
  return `${endings}, when one lies within ${toleranceText(params.ending_tolerance)} of the price aimed at, whichever is larger, and so near it that the next run would leave the price alone`
}

export type Setting = readonly [label: string, value: string]

/** The settings of a strategy version, in reading order. */
export function strategySettings(strategyType: StrategyType, params: StrategyParams): readonly Setting[] {
  const ratio = (bps: number): string => String(bps / BPS_SCALE)
  return [
    ['Aims at', aimText(strategyType, params)],
    ['Margin floor', `${percentText(params.floor_margin_bps)} of the price`],
    ['Largest change in one run', `${percentText(params.max_change_bps)} either way`],
    ['Price endings', endingsText(params)],
    ['Raises', params.allow_increase ? 'Allowed' : 'Not allowed'],
    ['Acts on', params.eligible_match_types.map((type) => MATCH_TYPE_LABELS[type]).join('; ')],
    ['Least match confidence', percentText(Math.round(params.min_confidence * BPS_SCALE))],
    ['Pack sizes', `From ${ratio(params.pack_ratio_bps.min)} to ${ratio(params.pack_ratio_bps.max)} times ours`],
    ['Leaves a price alone within', `${toleranceText(params.dead_band)} of it, whichever is larger`],
    ['A competitor price in doubt', params.hold_price_in_doubt ? 'Holds ours: one that stands apart from another pack size of the product while its stock is not shown' : 'Moves ours, with a note'],
  ]
}

type Outlier = NonNullable<StoredComparisonDetails['outlier']>

const ENOUGH_AGREE = 'Enough of them agree for this price to move none of ours.'
const ONLY_NOTED = 'Too few pack sizes agree to hold a price on, so it is only noted.'
const HELD_WITH_STOCK = 'Too few pack sizes agree to hold a price on that alone. The competitor’s stock is not shown either, and on the two doubts together this strategy holds our price.'

/**
 * How the competitor's price stands apart from the other pack sizes of the same product, and what follows from it.
 * `unit` is one unit of a pack in the run's category (a cell, a bag). `heldInDoubt` says the recommendation holds on
 * this price as one of two doubts, so it is more than noted.
 */
export function outlierText(outlier: Outlier, unit: string, heldInDoubt = false): string {
  const others = outlier.siblings === 1 ? 'the 1 other pack size' : `each of the ${outlier.siblings} other pack sizes`
  const nearest = outlier.nearest_pack_count === 1 ? 'single' : `${outlier.nearest_pack_count}-pack`
  const consequence = outlier.holds ? ENOUGH_AGREE : heldInDoubt ? HELD_WITH_STOCK : ONLY_NOTED
  return `${withArticleFirst(unit)} costs ${outlier.direction === 'above' ? 'more' : 'less'} here than in ${others} of the product near it; the nearest is the ${nearest} at ${moneyText(outlier.nearest_price_cents)}. ${consequence}`
}

const HELD_IN_DOUBT: ReasonCode = 'competitor_price_in_doubt'

/**
 * What there is to say about the competitor's side beyond its reading, each a sentence. A promotion and the stock
 * are stated with the reading itself. `reasonCode` is why the recommendation moves or holds; `unit` is one unit of a
 * pack in the run's category.
 */
export function competitorNotes(comparison: Pick<ComparisonRow, 'competitorName' | 'exclusionReason' | 'details'>, reasonCode: string, unit: string): readonly string[] {
  const { details } = comparison
  if (details === null) return []
  return [
    ...(comparison.exclusionReason === null ? [] : [`Not counted in the figures: ${exclusionText(comparison.exclusionReason).toLowerCase()}.`]),
    ...(details.outlier === null ? [] : [outlierText(details.outlier, unit, reasonCode === HELD_IN_DOUBT)]),
    ...(details.accepted_matches > 1 ? [`The product has ${details.accepted_matches} accepted matches at ${comparison.competitorName}; this is the one the run compared with.`] : []),
  ]
}
