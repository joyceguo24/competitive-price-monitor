import type { ComparisonFlag, ExclusionReason } from '@/core/compare/types'
import type { ComparisonRow, ComparisonSort, ComparisonView } from '@/db/queries/comparison-list'

export const VIEW_LABELS: Readonly<Record<ComparisonView, string>> = {
  all: 'All',
  compared: 'Compared',
  cheaper: 'We are cheaper',
  parity: 'At parity',
  pricier: 'We are dearer',
  shown_only: 'Shown only',
  not_compared: 'Not compared',
}

export const VIEW_NOTES: Readonly<Record<ComparisonView, string>> = {
  all: 'Every product of ours in the comparison, counted in the figures or not.',
  compared: 'The products the figures count: the same product at the competitor, both prices usable, pack sizes within bounds.',
  cheaper: 'Counted products where our price is below the competitor’s price for our pack size.',
  parity: 'Counted products where the two prices are within 1% of each other.',
  pricier: 'Counted products where our price is above the competitor’s price for our pack size.',
  shown_only: 'A gap is shown but not counted: the match is a similar product of another brand, or the pack sizes are too far apart for a fair price per pack.',
  not_compared: 'No gap could be worked out. Each row says why.',
}

export const SORT_LABELS: Readonly<Record<ComparisonSort, string>> = {
  gap_desc: 'Where we are dearest first',
  gap_asc: 'Where we are cheapest first',
  title: 'By product name',
}

export const POSITION_LABELS: Readonly<Record<ComparisonRow['position'], string>> = {
  cheaper: 'We are cheaper',
  parity: 'At parity',
  pricier: 'We are dearer',
  not_comparable: 'Not compared',
}

const EXCLUSION_LABELS: Readonly<Record<ExclusionReason, string>> = {
  no_match: 'No accepted match at the competitor',
  self_price_missing: 'We have no price on record',
  self_price_not_ok: 'Our newest price could not be used',
  self_other_store: 'Our price was read at another store',
  self_price_stale: 'Our price is too old',
  target_delisted: 'The competitor no longer lists the product',
  third_party_seller: 'Sold by another seller on the competitor’s site',
  competitor_price_missing: 'The competitor has no price on record',
  competitor_price_not_ok: 'The competitor’s newest price could not be used',
  competitor_other_store: 'The competitor’s price was read at another store',
  competitor_price_stale: 'The competitor’s price is too old',
  pack_count_unknown: 'A pack size is not known',
  prices_too_far_apart: 'The two prices were read too far apart in time',
  comparable_only: 'A similar product, not the same one: shown, not counted',
  pack_ratio_out_of_bounds: 'Pack sizes too far apart: shown, not counted',
}

/** Why a row is not counted. A reason this code does not know is shown as stored. */
export const exclusionText = (reason: string): string => (EXCLUSION_LABELS as Readonly<Record<string, string>>)[reason] ?? reason.replaceAll('_', ' ')

export const COMPARISON_FLAG_LABELS: Readonly<Record<ComparisonFlag, string>> = {
  competitor_promo: 'Competitor on promotion',
  self_promo: 'We are on promotion',
  competitor_stock_unknown: 'Competitor stock not shown',
  competitor_out_of_stock: 'Competitor out of stock',
  price_outlier: 'Apart from their other pack sizes',
}

/** "4-pack", "Single", or that the size was not read. */
export function packText(packCount: number | null): string {
  if (packCount === null) return 'Pack size not known'
  return packCount === 1 ? 'Single' : `${packCount}-pack`
}
