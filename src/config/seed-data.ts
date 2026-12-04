import type { StrategyParams } from '@/core/pricing/strategy-params'
import type { ProfileId } from '@/core/profiles/types'
import { DEFAULTS } from './defaults'
import type { SelfRetailer } from './env'

/**
 * Reference data loaded by `npm run db:seed`. Phase 0 settings are edited
 * here and re-seeded; there is no settings screen yet.
 */

export const LOWES_SLUG = 'lowes'
export const FLEET_FARM_SLUG = 'fleetfarm'
export const COMPETITOR_RETAILER_SLUG = 'homedepot'
export const BATTERIES_SLUG = 'batteries'

const LOWES = {
  slug: LOWES_SLUG,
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
} as const

const FLEET_FARM = {
  slug: FLEET_FARM_SLUG,
  name: 'Fleet Farm',
  baseUrl: 'https://www.fleetfarm.com',
  role: 'self',
  // Read from its own product pages (decision 21): robots.txt honoured, one request at a time, nothing retried after a refusal.
  allowedHosts: ['www.fleetfarm.com'],
  // A product page gives the site's online price and names no store.
  storeId: null,
  storeZip: null,
  acquireMode: 'direct',
  // For a site read directly, the page cap is the most product pages one run reads.
  pacing: { min_delay_ms: DEFAULTS.direct.minDelayMs, max_pages_per_query: DEFAULTS.direct.maxProductPagesPerRun },
  isActive: true,
} as const

const HOME_DEPOT = {
  slug: COMPETITOR_RETAILER_SLUG,
  name: 'The Home Depot',
  baseUrl: 'https://www.homedepot.com',
  role: 'competitor',
  // Data comes from the SerpApi data API; our code never calls homedepot.com.
  allowedHosts: ['serpapi.com'],
  // A call without a store id silently returns another store's prices. The seed pins the one in our
  // retailer's market (HOME_DEPOT_STORE_FOR below); this is Bronx Terminal, the Lowe's comparison's store.
  storeId: '6891',
  storeZip: '10451',
  acquireMode: 'api',
  pacing: {
    min_delay_ms: DEFAULTS.serpApi.minDelayMs,
    max_pages_per_query: DEFAULTS.serpApi.maxPagesPerQuery,
  },
  isActive: true,
} as const

/** Our retailer, by the name `SELF_RETAILER` gives it. A database holds one. */
export const SELF_RETAILER_SEEDS = { lowes: LOWES, fleetfarm: FLEET_FARM } as const

/** Every retailer the seed knows: both candidates for "us", and the competitor. */
export const SEED_RETAILERS = [LOWES, FLEET_FARM, HOME_DEPOT] as const

export type SeedRetailer = (typeof SEED_RETAILERS)[number]

/** The retailers a database holds: ours, then the competitor. */
export const seedRetailersFor = (self: SelfRetailer): readonly SeedRetailer[] => [SELF_RETAILER_SEEDS[self], HOME_DEPOT]

/**
 * The Home Depot store each of ours is compared with: one in the same market,
 * since Home Depot prices differ by store. Fleet Farm trades in the Upper
 * Midwest only, so its comparison uses the store in Appleton, Wisconsin, its
 * home town, rather than the Bronx store the Lowe's comparison was built on.
 * Chosen by Claude on 3 December 2026 (decision 21); `HOMEDEPOT_STORE_ID` and
 * `HOMEDEPOT_STORE_ZIP` in `.env.local` pin another, on a new database.
 */
export const HOME_DEPOT_STORE_FOR: Readonly<Record<SelfRetailer, Readonly<{ id: string; zip: string }>>> = {
  lowes: { id: '6891', zip: '10451' },
  fleetfarm: { id: '4928', zip: '54915' },
}

type SeedCategory = Readonly<{
  slug: string
  name: string
  parentSlug: string | null
  priority: number
  /** How the category's products are read, matched and grouped (`src/core/profiles`). A child takes its root's. */
  matchingProfile: ProfileId
}>

/** Parents are listed before their children. */
export const SEED_CATEGORIES: readonly SeedCategory[] = [
  { slug: BATTERIES_SLUG, name: 'Batteries', parentSlug: null, priority: 1, matchingProfile: 'batteries' },
  { slug: 'batteries-aa', name: 'AA', parentSlug: BATTERIES_SLUG, priority: 1, matchingProfile: 'batteries' },
  { slug: 'batteries-aaa', name: 'AAA', parentSlug: BATTERIES_SLUG, priority: 2, matchingProfile: 'batteries' },
  { slug: 'batteries-c', name: 'C', parentSlug: BATTERIES_SLUG, priority: 3, matchingProfile: 'batteries' },
  { slug: 'batteries-d', name: 'D', parentSlug: BATTERIES_SLUG, priority: 4, matchingProfile: 'batteries' },
  { slug: 'batteries-9v', name: '9V', parentSlug: BATTERIES_SLUG, priority: 5, matchingProfile: 'batteries' },
  { slug: 'batteries-coin-button', name: 'Coin and button', parentSlug: BATTERIES_SLUG, priority: 6, matchingProfile: 'batteries' },
  { slug: 'batteries-specialty', name: 'Specialty', parentSlug: BATTERIES_SLUG, priority: 7, matchingProfile: 'batteries' },
]

export const TRASH_BAGS_SLUG = 'trash-bags'
export const LIGHT_BULBS_SLUG = 'light-bulbs'
export const POWER_TOOLS_SLUG = 'power-tools'

/**
 * The categories added on 4 December 2026 at the owner's request ("do all
 * three, trash bags, light bulbs, and power tools"), chosen from what Fleet
 * Farm's sitemap and Home Depot both carry. Seeded only when Fleet Farm's
 * prices are ours: the hand-entered Lowe's sheets cover batteries alone. Each
 * is a root of its own, grouped by its profile rather than by child categories.
 */
export const FLEET_FARM_CATEGORIES: readonly SeedCategory[] = [
  { slug: TRASH_BAGS_SLUG, name: 'Trash bags', parentSlug: null, priority: 2, matchingProfile: 'trash_bags' },
  { slug: LIGHT_BULBS_SLUG, name: 'Light bulbs', parentSlug: null, priority: 3, matchingProfile: 'light_bulbs' },
  { slug: POWER_TOOLS_SLUG, name: 'Power tools', parentSlug: null, priority: 4, matchingProfile: 'power_tools' },
]

/** The categories a database holds, by whose prices are ours. */
export const seedCategoriesFor = (self: SelfRetailer): readonly SeedCategory[] => (self === 'fleetfarm' ? [...SEED_CATEGORIES, ...FLEET_FARM_CATEGORIES] : SEED_CATEGORIES)

type SeedEntry = Readonly<{
  retailerSlug: string
  categorySlug: string
  entryUrl: string
  label: string
}>

const SERPAPI_SEARCH = 'serpapi:home_depot?q='
const COMPETITOR_SEARCH_QUERY = 'batteries'

/**
 * Where each category is collected from. Home Depot entries are keyword
 * searches; only "AA batteries" was exercised in the spike. The first task of
 * P0.3 checks whether subcategory browsing by filter token works and, if so,
 * replaces these.
 */
export const SEED_RETAILER_CATEGORIES: readonly SeedEntry[] = [
  {
    retailerSlug: LOWES_SLUG,
    categorySlug: BATTERIES_SLUG,
    entryUrl: 'import:lowes/batteries',
    label: 'Hand-entered price sheet (data/import/lowes/)',
  },
  {
    // Fleet Farm's category listings load through an address robots.txt closes, so the sitemap is the way in.
    retailerSlug: FLEET_FARM_SLUG,
    categorySlug: BATTERIES_SLUG,
    entryUrl: 'https://www.fleetfarm.com/sitemap.xml',
    label: 'Sitemap: battery product pages',
  },
  {
    // One search, paged to the end. Home Depot's category filter tokens do not
    // narrow an API search (checked live, P0.3), so subcategories are assigned
    // from product attributes in the normalize step instead.
    retailerSlug: COMPETITOR_RETAILER_SLUG,
    categorySlug: BATTERIES_SLUG,
    entryUrl: `${SERPAPI_SEARCH}${encodeURIComponent(COMPETITOR_SEARCH_QUERY)}`,
    label: `Search: ${COMPETITOR_SEARCH_QUERY}`,
  },
  // The categories of 4 December 2026. Fleet Farm's one sitemap serves each: its profile picks its pages.
  ...FLEET_FARM_CATEGORIES.map((category) => ({
    retailerSlug: FLEET_FARM_SLUG,
    categorySlug: category.slug,
    entryUrl: 'https://www.fleetfarm.com/sitemap.xml',
    label: `Sitemap: ${category.name.toLowerCase()} product pages`,
  })),
  // Searches capped at a few pages each (`DEFAULTS.serpApi.categoryLimits`): the best matches come first.
  ...[
    [TRASH_BAGS_SLUG, 'trash bags'],
    [LIGHT_BULBS_SLUG, 'led light bulbs'],
    // The two brands both stores carry in depth; one search each.
    [POWER_TOOLS_SLUG, 'milwaukee m18'],
    [POWER_TOOLS_SLUG, 'dewalt 20v max'],
  ].map(([categorySlug = '', query = '']) => ({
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
  // The same item only. A larger pack costs less a cell (about 12% for each doubling at Home Depot), so a match
  // with another pack size carries a bias about as large as the largest change allowed. Such a match is still
  // compared and shown. To act on it again, add 'equivalent' here and run `npm run setup`.
  // Narrowed by Claude on 2026-11-27. REQUIREMENTS.md, decision 15, says how the decision stands.
  eligible_match_types: ['exact'],
  min_confidence: DEFAULTS.pricing.minMatchConfidence,
  pack_ratio_bps: { min: DEFAULTS.pricing.packRatioBps.min, max: DEFAULTS.pricing.packRatioBps.max },
  allow_increase: true,
  // A competitor price that stands apart from one nearby pack size, on a listing whose stock is not shown, holds ours.
  // Added by Claude on 2026-11-27 with the change above. Set it to false to let such a price move ours again, marked.
  hold_price_in_doubt: true,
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
