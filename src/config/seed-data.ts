import type { StrategyParams } from '@/core/pricing/strategy-params'
import { DEFAULTS } from './defaults'

/**
 * Reference data loaded by `npm run db:seed`. Phase 0 settings are edited
 * here and re-seeded; there is no settings screen yet.
 */

export const SELF_RETAILER_SLUG = 'lowes'
export const COMPETITOR_RETAILER_SLUG = 'homedepot'
export const BATTERIES_SLUG = 'batteries'

export const SEED_RETAILERS = [
  {
    slug: SELF_RETAILER_SLUG,
    name: "Lowe's",
    baseUrl: 'https://www.lowes.com',
    role: 'self',
    // No tool of ours reads lowes.com: prices arrive as a hand-entered file.
    allowedHosts: [],
    // Named by Joyce when she starts the price sheet (REQUIREMENTS open item A).
    storeId: null,
    storeZip: null,
    acquireMode: 'import',
    pacing: null,
    isActive: true,
  },
  {
    slug: COMPETITOR_RETAILER_SLUG,
    name: 'The Home Depot',
    baseUrl: 'https://www.homedepot.com',
    role: 'competitor',
    // Data comes from the SerpApi data API; our code never calls homedepot.com.
    allowedHosts: ['serpapi.com'],
    // Bronx Terminal. A call without this id silently returns another store's prices.
    storeId: '6891',
    storeZip: '10451',
    acquireMode: 'api',
    pacing: {
      min_delay_ms: DEFAULTS.serpApi.minDelayMs,
      max_pages_per_query: DEFAULTS.serpApi.maxPagesPerQuery,
    },
    isActive: true,
  },
] as const

type SeedCategory = Readonly<{
  slug: string
  name: string
  parentSlug: string | null
  priority: number
}>

/** Parents are listed before their children. */
export const SEED_CATEGORIES: readonly SeedCategory[] = [
  { slug: BATTERIES_SLUG, name: 'Batteries', parentSlug: null, priority: 1 },
  { slug: 'batteries-aa', name: 'AA', parentSlug: BATTERIES_SLUG, priority: 1 },
  { slug: 'batteries-aaa', name: 'AAA', parentSlug: BATTERIES_SLUG, priority: 2 },
  { slug: 'batteries-c', name: 'C', parentSlug: BATTERIES_SLUG, priority: 3 },
  { slug: 'batteries-d', name: 'D', parentSlug: BATTERIES_SLUG, priority: 4 },
  { slug: 'batteries-9v', name: '9V', parentSlug: BATTERIES_SLUG, priority: 5 },
  { slug: 'batteries-coin-button', name: 'Coin and button', parentSlug: BATTERIES_SLUG, priority: 6 },
  { slug: 'batteries-specialty', name: 'Specialty', parentSlug: BATTERIES_SLUG, priority: 7 },
]

export const BATTERIES_MATCHING_PROFILE = 'batteries'

type SeedEntry = Readonly<{
  retailerSlug: string
  categorySlug: string
  entryUrl: string
  label: string
}>

const SERPAPI_SEARCH = 'serpapi:home_depot?q='

/**
 * Where each category is collected from. Home Depot entries are keyword
 * searches; only "AA batteries" was exercised in the spike. The first task of
 * P0.3 checks whether subcategory browsing by filter token works and, if so,
 * replaces these.
 */
export const SEED_RETAILER_CATEGORIES: readonly SeedEntry[] = [
  {
    retailerSlug: SELF_RETAILER_SLUG,
    categorySlug: BATTERIES_SLUG,
    entryUrl: 'import:lowes/batteries',
    label: 'Hand-entered price sheet (data/import/lowes/)',
  },
  ...(
    [
      ['batteries-aa', 'AA batteries'],
      ['batteries-aaa', 'AAA batteries'],
      ['batteries-c', 'C batteries'],
      ['batteries-d', 'D batteries'],
      ['batteries-9v', '9V batteries'],
      ['batteries-coin-button', 'coin button cell batteries'],
      ['batteries-specialty', 'CR123A batteries'],
      ['batteries-specialty', '23A batteries'],
      ['batteries-specialty', 'N batteries'],
      ['batteries-specialty', 'AAAA batteries'],
    ] as const
  ).map(([categorySlug, query]) => ({
    retailerSlug: COMPETITOR_RETAILER_SLUG,
    categorySlug,
    entryUrl: `${SERPAPI_SEARCH}${encodeURIComponent(query)}`,
    label: `Search: ${query}`,
  })),
]

const SHARED_STRATEGY_PARAMS: StrategyParams = {
  schema_version: 1,
  beat_bps: 0,
  beat_cents: 0,
  floor_margin_bps: DEFAULTS.pricing.floorMarginBps,
  max_change_bps: DEFAULTS.pricing.maxChangeBps,
  allowed_endings: [...DEFAULTS.pricing.allowedEndings],
  ending_tolerance: {
    min_cents: DEFAULTS.pricing.endingTolerance.minCents,
    bps: DEFAULTS.pricing.endingTolerance.bps,
  },
  dead_band: { min_cents: DEFAULTS.pricing.deadBand.minCents, bps: DEFAULTS.pricing.deadBand.bps },
  eligible_match_types: ['exact', 'equivalent'],
  min_confidence: DEFAULTS.pricing.minMatchConfidence,
  pack_ratio_bps: { min: DEFAULTS.pricing.packRatioBps.min, max: DEFAULTS.pricing.packRatioBps.max },
  allow_increase: true,
}

/** Phase 0 runs both strategies against the same comparisons (REQUIREMENTS 6.4). */
export const SEED_STRATEGIES = [
  { categoryId: null, name: 'Match', strategyType: 'match', params: SHARED_STRATEGY_PARAMS },
  {
    categoryId: null,
    name: 'Beat by 5%',
    strategyType: 'beat_pct',
    params: { ...SHARED_STRATEGY_PARAMS, beat_bps: DEFAULTS.pricing.beatBps },
  },
] as const
