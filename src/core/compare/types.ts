import type { Availability, PriceStatus } from '../prices/price-fact'

/** The vocabulary of a comparison (design doc 9). The schema, the stored JSON and the pages share it. */

export const COMPARISON_POSITIONS = ['cheaper', 'parity', 'pricier', 'not_comparable'] as const
export type ComparisonPosition = (typeof COMPARISON_POSITIONS)[number]

/**
 * Why a row is outside the KPI population. When several apply, the one
 * listed first is stored.
 */
export const EXCLUSION_REASONS = [
  'no_match',
  'self_price_missing',
  'self_price_not_ok',
  'self_other_store',
  'self_price_stale',
  'target_delisted',
  'third_party_seller',
  'competitor_price_missing',
  'competitor_price_not_ok',
  'competitor_other_store',
  'competitor_price_stale',
  'pack_count_unknown',
  'prices_too_far_apart',
  /** Compared and shown, never counted: the match is a similar product, not the same one. */
  'comparable_only',
  /** Compared and shown, never counted: the two packs are too far apart in size. */
  'pack_ratio_out_of_bounds',
] as const
export type ExclusionReason = (typeof EXCLUSION_REASONS)[number]

/** What a reader should know about a comparison that is otherwise sound. */
export const COMPARISON_FLAGS = ['competitor_promo', 'self_promo', 'competitor_stock_unknown', 'competitor_out_of_stock', 'price_outlier'] as const
export type ComparisonFlag = (typeof COMPARISON_FLAGS)[number]

export type PageKind = 'listing' | 'detail'

/** One price observation, as far as comparing needs it. Times are milliseconds since 1970, UTC. */
export type ObservationView = Readonly<{
  id: number
  pipelineRunId: number | null
  observedAt: number
  pageKind: PageKind
  priceCents: number | null
  regularPriceCents: number | null
  isPromo: boolean
  priceStatus: PriceStatus
  availability: Availability
  storeId: string | null
}>

export type ComparedMatchType = 'exact' | 'equivalent' | 'comparable'
export type AcceptedStatus = 'auto_accepted' | 'approved'

/** An accepted pair of one of our products, with what is known of the competitor's product. */
export type AcceptedMatch = Readonly<{
  matchId: number
  targetProductId: number
  matchType: ComparedMatchType
  status: AcceptedStatus
  /** As stored. A person's approval counts as full confidence whatever is stored. */
  confidence: number
  targetPackCount: number | null
  isTargetActive: boolean
  isTargetThirdParty: boolean
  /** The observations this run may use: not superseded, and recorded by this run or an earlier one. */
  observations: readonly ObservationView[]
}>

export type SelfSide = Readonly<{ productId: number; packCount: number | null; observations: readonly ObservationView[] }>

export type OutlierRules = Readonly<{
  /** How far apart two per-unit prices must be, in basis points of the lower one, to count as out of line. */
  thresholdBps: number
  /** With fewer nearby pack sizes than this, an outlier is marked but still may move a price. */
  minSiblingsToHold: number
  /** Which other pack sizes of the same product are near enough to compare with: their pack size divided by the match's. */
  siblingPackRatioBps: Readonly<{ min: number; max: number }>
}>

export type CompareSettings = Readonly<{
  /** The moment the comparison is taken to be made. Ages are counted back from it. */
  asOf: number
  maxAgeMs: number
  maxPairGapMs: number
  /** A gap smaller than this share of the competitor's price is parity. */
  parityBps: number
  /** Competitor pack size divided by ours: outside it a comparison is shown but not counted. */
  packRatioBps: Readonly<{ min: number; max: number }>
  outlier: OutlierRules
  /** The store each side's prices must come from. Null accepts whatever store the prices carry. */
  selfStoreId: string | null
  competitorStoreId: string | null
}>

export type OutlierFinding = Readonly<{
  /** The match's per-unit price lies above, or below, every nearby pack size. */
  direction: 'above' | 'below'
  siblings: number
  /** Enough nearby pack sizes agree: the price may not move ours. */
  holds: boolean
  /** The nearby pack whose per-unit price is closest. */
  nearestPriceCents: number
  nearestPackCount: number
}>

export type ComparisonDetails = Readonly<{
  flags: readonly ComparisonFlag[]
  competitorAvailability: Availability | null
  /** The competitor's regular price while the compared price is a promotion. */
  competitorRegularPriceCents: number | null
  outlier: OutlierFinding | null
  /** How many accepted matches the product has at this competitor; one of them is the row's. */
  acceptedMatches: number
}>

/** One row of `comparisons`, before it has a run and a competitor. */
export type ComparisonDraft = Readonly<{
  sourceProductId: number
  matchId: number | null
  matchType: ComparedMatchType | null
  matchConfidence: number | null
  matchStatus: AcceptedStatus | null
  packRatioBps: number | null
  selfObservationId: number | null
  competitorObservationId: number | null
  /** Set only when our price may be used: an ok price, fresh, from the right store. */
  selfPriceCents: number | null
  competitorPriceCents: number | null
  competitorEquivPriceCents: number | null
  gapCents: number | null
  gapBps: number | null
  position: ComparisonPosition
  exclusionReason: ExclusionReason | null
  details: ComparisonDetails
}>
