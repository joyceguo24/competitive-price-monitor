import { CATEGORY_PROFILE_IDS } from '@/core/profiles/types'
import type { JobStatus } from '@/core/runs/stepper'
import { percentText } from '../_pricing/format'
import { labelsFor } from '../_profiles/labels'

export const JOB_STATUS_LABELS: Readonly<Record<JobStatus, string>> = {
  queued: 'Waiting',
  running: 'Running',
  succeeded: 'Done',
  partial: 'Done, with gaps',
  failed: 'Failed',
  blocked: 'Needs a decision',
  cancelled: 'Cancelled',
}

/** Names for the numbers a job reports. A number without a name here is shown under its own key. */
const STAT_LABELS: Readonly<Record<string, string>> = {
  files_found: 'Sheets found',
  files_new: 'New sheets',
  files_already_imported: 'Sheets already imported',
  files_unreadable: 'Sheets that could not be opened',
  files: 'Sheets read',
  files_refused: 'Sheets refused',
  rows_read: 'Rows read',
  rows_imported: 'Rows imported',
  rows_unchanged: 'Rows already on file',
  rows_rejected: 'Rows left out',
  rows_to_confirm: 'Prices to confirm',
  calls: 'Calls made',
  tasks: 'Calls planned',
  tasks_done: 'Calls answered with a usable response',
  listing_pages: 'Search pages',
  listing_pages_expected: 'Search pages expected',
  product_calls: 'Product calls',
  product_calls_deferred: 'Product calls left for a later run',
  products_seen: 'Products seen',
  responses: 'Responses read',
  unreadable: 'Responses that could not be read',
  product_records: 'Product records read',
  observations_added: 'Prices recorded',
  delisted: 'Products marked no longer listed',
  delist_held: 'Delistings held back to be checked',
  parse_yield_bps: 'Products that could be read',
  hidden_prices: 'Products shown without a price',
  ticks: 'Steps of a placeholder job, which did no work',
  // A retailer's own site, read directly (decision 21).
  requests: 'Requests made',
  sitemap_files: 'Sitemap files',
  sitemap_reused: 'Sitemap reused from an earlier run (1 = yes)',
  battery_pages: 'Battery pages in the sitemap',
  category_pages: 'Pages of the category in the sitemap',
  product_pages: 'Product pages planned',
  product_pages_read: 'Product pages read',
  product_pages_gone: 'Product pages no longer there',
  product_pages_failed: 'Product pages that could not be read',
  product_pages_left: 'Product pages left for a later run',
  pages: 'Pages read',
  without_product_data: 'Pages with no product data',
  priced: 'Products with a price',
  products: 'Products',
  written: 'Changed',
  unchanged: 'Unchanged',
  in_scope: 'Compared',
  out_of_scope: 'Not compared',
  out_charger: 'Chargers',
  out_bundle: 'Sold with a charger or device',
  out_accessory: 'Accessories',
  out_device: 'Devices',
  out_power_tool_pack: 'Power-tool batteries',
  out_vehicle_battery: 'Vehicle or lead-acid batteries',
  out_device_pack: 'Battery packs for a device',
  out_multi_size: 'Several sizes in one pack',
  out_size_outside_vocabulary: 'Sizes not compared',
  complete: 'With complete attributes',
  incomplete: 'Missing an attribute',
  conflicts: 'Sources disagree',
  assumed_single: 'Count assumed to be one',
  unknown_brands: 'Brands not in the brand list',
  unknown_lines: 'Without a known product line',
  unreadable_details: 'Stored details that could not be read',
  our_products: 'Our products on sale',
  their_products: 'Competitor products on sale',
  pairs: 'Pairs found',
  pairs_written: 'Pairs new or changed',
  pairs_unchanged: 'Pairs unchanged',
  decisions_kept: 'Pairs a person decided, left alone',
  no_brand: 'Compared products with no known brand, paired by barcode only',
  superseded: 'Pairs no longer produced',
  to_recheck: 'Decisions to look at again',
  match_exact: 'Same item',
  match_equivalent: 'Same product, another pack size',
  match_comparable: 'Another brand, comparable',
  match_undetermined: 'Not settled',
  auto_accepted: 'Accepted by rule',
  auto_rejected: 'Rejected by the adjudicator',
  to_review: 'Waiting for review',
  sent_to_adjudicator: 'Pairs the rules could not settle',
  adjudicated: 'Answered by the adjudicator',
  adjudication_cost_cents: 'Adjudication cost, in cents',
  review_normalization_conflict: 'Review: identifiers match, attributes do not',
  review_attribute_conflict: 'Review: sources disagree on an attribute',
  review_assumed_pack_count: 'Review: pack count was assumed',
  review_llm_unavailable: 'Review: no adjudicator was available',
  review_llm_low_confidence: 'Review: the adjudicator was not sure',
  review_llm_cross_check: 'Review: the adjudicator answer did not fit the stored size, count or brand, or left one out',
  review_budget_exhausted: 'Review: the adjudication budget ran out',
  review_llm_out_of_time: 'Review: the adjudicator ran out of time',
  review_llm_refused: 'Review: the adjudicator declined to answer',
  review_llm_truncated: 'Review: the adjudicator answer was cut short',
  review_llm_invalid_answer: 'Review: the adjudicator answer could not be read',
  review_llm_error: 'Review: the adjudicator call failed',
  priced_products: 'Our products in the comparison',
  simulated_products: 'Of those, with made-up prices',
  costs_generated: 'Simulated costs made up',
  costs_restored: 'Cost lines put back in the cost file',
  costs_loaded: 'Simulated costs loaded from the cost file',
  costs_updated: 'Costs changed in the cost file by hand',
  costs_unchanged: 'Simulated costs already on file',
  without_price: 'Products with no price to base a cost on',
  unknown_items: 'Cost file lines for items we do not sell',
  competitors: 'Competitors',
  compared: 'Compared: same product, both prices usable',
  compared_same_item: 'Of those, the same item',
  shown_only: 'Shown only: similar product, or pack sizes too far apart',
  no_match: 'No accepted match',
  not_comparable: 'Matched, but a price could not be used',
  cheaper: 'We are cheaper',
  parity: 'At parity',
  pricier: 'We are dearer',
  competitor_promotions: 'Compared with a promotion price',
  stock_unknown: 'Competitor stock not known',
  price_outliers: 'Competitor price apart from its other pack sizes',
  strategies: 'Strategies applied',
  comparisons: 'Comparisons read',
  recommendations: 'Recommendations written',
  price_decreases: 'Price cuts',
  price_increases: 'Price rises',
  holds: 'Holds',
  floor_corrections: 'Prices below their margin floor',
}

/** True when a figure has a name of its own. A name every object inherits, such as `toString`, is not one. */
export const isNamedStat = (key: string): boolean => Object.hasOwn(STAT_LABELS, key)

const OUT_OF_SCOPE = 'out_'

/**
 * Why another profile set products aside, from the stat's key (`out_<reason>`): the run's report counts them
 * by reason, and each profile words its own reasons. A reason no profile words keeps its key's words.
 */
function scopeStatLabel(reason: string): string {
  const worded = CATEGORY_PROFILE_IDS.map((profile) => labelsFor(profile).scopeReason(reason)).find((label) => label !== reason)
  return worded ?? reason.replaceAll('_', ' ')
}

export function statLabel(key: string): string {
  if (isNamedStat(key)) return STAT_LABELS[key]
  return key.startsWith(OUT_OF_SCOPE) ? scopeStatLabel(key.slice(OUT_OF_SCOPE.length)) : key.replaceAll('_', ' ')
}

/** Figures stored in parts of ten thousand. They are shown as a percentage. */
const SHARE_STATS: ReadonlySet<string> = new Set(['parse_yield_bps'])

/** A figure as the run page prints it. */
export const statValue = (key: string, value: number): string => (SHARE_STATS.has(key) ? percentText(value) : String(value))

const REFUSAL_LABELS: Readonly<Record<string, string>> = {
  malformed_quotes: 'A quotation mark is not closed',
  no_header: 'The sheet is empty',
  wrong_columns: 'The columns do not match the template',
  too_many_rows: 'The sheet has too many rows',
}

export const refusalLabel = (code: string): string => REFUSAL_LABELS[code] ?? code

export const SEVERITY_LABELS = { error: 'Left out', warning: 'Imported, needs checking' } as const
