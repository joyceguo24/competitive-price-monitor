import type { MatchRule } from '@/core/match/types'
import type { MatchRow, MatchView } from '@/db/queries/match-list'

export const VIEW_LABELS: Readonly<Record<MatchView, string>> = {
  queue: 'To review',
  audit: 'Settled without a person',
  all: 'All matches',
}

export const VIEW_NOTES: Readonly<Record<MatchView, string>> = {
  queue: 'Pairs that need a person: the rules or the adjudicator could not settle them, or a product changed after a decision.',
  audit: 'Pairs settled without a person: accepted as the same item or the same product in another pack size, or accepted or turned down by the adjudicator. Approve or reject each one once to measure how often that is right.',
  all: 'Every pair, whatever its state.',
}

export const MATCH_TYPE_LABELS: Readonly<Record<MatchRow['matchType'], string>> = {
  exact: 'Same item',
  equivalent: 'Same product, another pack size',
  comparable: 'Another brand, comparable',
  undetermined: 'Not settled',
}

const STATUS_LABELS: Readonly<Record<MatchRow['status'], string>> = {
  auto_accepted: 'Accepted by rule',
  auto_rejected: 'Rejected by the adjudicator',
  needs_review: 'Waiting for review',
  approved: 'Approved',
  rejected: 'Rejected',
  superseded: 'No longer produced',
}

export const statusText = (row: Pick<MatchRow, 'status' | 'method'>): string =>
  row.status === 'auto_accepted' && row.method === 'llm' ? 'Accepted by the adjudicator' : STATUS_LABELS[row.status]

export const RULE_TEXT: Readonly<Record<MatchRule, string>> = {
  R1: 'The barcodes are equal.',
  R2: 'Brand and model number are equal.',
  R3: 'Same brand, product line and pack count; the model numbers differ or one is not known.',
  R4: 'Same brand and product line, in another pack size.',
  R5: 'Same brand, size and chemistry, but the product line of at least one is not known, so the rules cannot tell whether this is the same product.',
  R6: 'Different brands in the same performance tier, with the same size and chemistry.',
  R7: 'Different brands with the same size and chemistry; the tiers differ or are not known.',
}

const REVIEW_REASON_TEXT: Readonly<Record<string, string>> = {
  normalization_conflict: 'The identifiers say these are one item, but the size, chemistry or pack count read for them do not agree or are missing. One of the two was probably read wrongly.',
  attribute_conflict: 'Two sources disagree about an attribute of one of these products.',
  assumed_pack_count: 'No pack count was stated for one of these products, so one cell was assumed.',
  llm_unavailable: 'The rules could not settle this pair and no adjudicator was available.',
  llm_low_confidence: 'The adjudicator was not sure enough for its answer to be taken.',
  llm_cross_check: 'The adjudicator read a size or pack count that differs from the one stored, left one out, or called two products of one brand a comparable of another brand.',
  budget_exhausted: 'The adjudication budget for the run was used up before this pair.',
  llm_out_of_time: 'The run ended its adjudication time before this pair.',
  llm_refused: 'The adjudicator declined to answer for this pair.',
  llm_truncated: 'The adjudicator answer was cut short.',
  llm_invalid_answer: 'The adjudicator answer could not be read.',
  llm_error: 'The call to the adjudicator failed.',
}

export const reviewReasonText = (reason: string): string => REVIEW_REASON_TEXT[reason] ?? reason.replaceAll('_', ' ')

export const BASIS_FIELD_LABELS = { brand: 'brand', size: 'size', chemistry: 'chemistry', pack_count: 'pack count', product_line: 'product line' } as const

/** "3 times ours", "half ours": the competitor's pack against ours. Empty when the packs are equal or one is unknown. */
export function packRatioText(packRatioBps: number | null): string {
  if (packRatioBps === null || packRatioBps === 10_000) return ''
  const ratio = packRatioBps / 10_000
  return `Their pack holds ${Number(ratio.toFixed(2))} times as many cells as ours.`
}

export const confidenceText = (confidence: number): string => `${Math.round(confidence * 100)}%`

/**
 * "97% sure": what the rules or the adjudicator estimated for the type they
 * gave the pair. Empty where there is no such estimate to show: a pair that
 * waits undecided, one nobody could estimate, and one a person decided,
 * whose type is the person's and may not be the one that was estimated.
 */
export function confidenceBadgeText(match: Pick<MatchRow, 'status' | 'matchType' | 'confidence'>): string {
  const decidedByPerson = match.status === 'approved' || match.status === 'rejected'
  const waitsUndecided = match.status === 'needs_review' && match.matchType === 'undetermined'
  return decidedByPerson || waitsUndecided || match.confidence === 0 ? '' : `${confidenceText(match.confidence)} sure`
}
