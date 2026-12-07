import { toCsv, type CsvCell } from '@/core/csv/write'
import { cents, decimalStringFromCents } from '@/core/money/money'
import type { PricingRun } from '@/db/queries/pricing-run'
import type { RecommendationExport } from '@/db/queries/recommendation-list'
import { reasonText } from './labels'

/**
 * The recommendations of a run under one strategy as a CSV file (design doc
 * 13). Every line says what its numbers rest on, and every column that holds
 * a simulated value says so in its name: a line copied out of the file still
 * cannot be taken for a real price or a real margin.
 */

export const EXPORT_COLUMNS = [
  'data_basis',
  'run_id',
  'prices_as_of',
  'strategy',
  'item_number',
  'product',
  'pack_count',
  'current_price',
  'competitor',
  'competitor_item_number',
  'competitor_product',
  'competitor_pack_count',
  'match_type',
  'competitor_price',
  'competitor_price_for_our_pack',
  'target_price',
  'recommended_price',
  'price_change',
  'action',
  'reason_code',
  'reason',
  'constraints_applied',
  'notes',
  'unit_cost_simulated',
  'margin_before_pct_simulated',
  'margin_after_pct_simulated',
  'weekly_units_simulated',
  'weekly_margin_change_simulated',
  'status',
] as const

type ExportRun = Pick<PricingRun, 'id' | 'asOf' | 'simulatedProducts'>
type ExportRow = RecommendationExport['rows'][number]

const BPS_PER_PERCENT = 100
const PERCENT_DECIMALS = 2
const LIST_SEPARATOR = '; '

const money = (amountCents: number | null): string | null => (amountCents === null ? null : decimalStringFromCents(cents(amountCents)))
const percent = (bps: number | null): string | null => (bps === null ? null : (bps / BPS_PER_PERCENT).toFixed(PERCENT_DECIMALS))

/**
 * The weekly units behind the stored weekly figure. They are read from the
 * cost row as it is now: when the cost file was edited after the run, they no
 * longer give that figure, and the cell is left empty sooner than put a
 * volume beside a figure it did not produce.
 */
function unitsBehind(effectCents: number | null, changeCents: number | null, weeklyUnits: number | null): number | null {
  if (effectCents === null || weeklyUnits === null) return null
  return (changeCents ?? 0) * weeklyUnits === effectCents ? weeklyUnits : null
}

function toLine(run: ExportRun, strategyName: string, { recommendation: row, comparison, weeklyUnits }: ExportRow): Readonly<Record<(typeof EXPORT_COLUMNS)[number], CsvCell>> {
  const change = row.currentPriceCents === null || row.recommendedPriceCents === null ? null : row.recommendedPriceCents - row.currentPriceCents
  return {
    data_basis: row.product.isSimulated ? 'simulated price and simulated cost' : 'recorded price and simulated cost',
    run_id: run.id,
    prices_as_of: new Date(run.asOf).toISOString(),
    strategy: strategyName,
    item_number: row.product.externalId,
    product: row.product.title,
    pack_count: row.product.packCount,
    current_price: money(row.currentPriceCents),
    competitor: comparison?.match == null ? null : comparison.competitorName,
    competitor_item_number: comparison?.target?.externalId ?? null,
    competitor_product: comparison?.target?.title ?? null,
    competitor_pack_count: comparison?.target?.packCount ?? null,
    match_type: comparison?.match?.type ?? null,
    competitor_price: money(comparison?.competitorPriceCents ?? null),
    competitor_price_for_our_pack: money(row.competitorEquivPriceCents),
    target_price: money(row.targetPriceCents),
    recommended_price: money(row.recommendedPriceCents),
    price_change: money(change),
    action: row.action,
    reason_code: row.reasonCode,
    reason: reasonText(row.reasonCode, row.matchType),
    constraints_applied: (row.constraints?.steps ?? []).map((step) => `${step.code} ${money(step.before_cents)}>${money(step.after_cents)}`).join(LIST_SEPARATOR),
    notes: (row.constraints?.flags ?? []).join(LIST_SEPARATOR),
    unit_cost_simulated: money(row.unitCostCents),
    margin_before_pct_simulated: percent(row.marginBeforeBps),
    margin_after_pct_simulated: percent(row.marginAfterBps),
    weekly_units_simulated: unitsBehind(row.estWeeklyMarginDeltaCents, change, weeklyUnits),
    weekly_margin_change_simulated: money(row.estWeeklyMarginDeltaCents),
    status: row.status,
  }
}

/** The file's text: a header, then one line a recommendation. */
export function recommendationsCsv(run: ExportRun, strategyName: string, exported: RecommendationExport): string {
  const lines = exported.rows.map((row) => {
    const line = toLine(run, strategyName, row)
    return EXPORT_COLUMNS.map((column) => line[column])
  })
  return toCsv([[...EXPORT_COLUMNS], ...lines])
}

const NOT_A_SLUG_CHARACTER = /[^a-z0-9]+/g
const EDGE_DASHES = /^-+|-+$/g
const MAX_SLUG_LENGTH = 40

/** A file name made of lower-case letters, digits and dashes alone, so it is safe in a response header as it stands. */
export function exportFileName(run: ExportRun, strategyName: string): string {
  const slug = strategyName.toLowerCase().replace(NOT_A_SLUG_CHARACTER, '-').replace(EDGE_DASHES, '').slice(0, MAX_SLUG_LENGTH).replace(EDGE_DASHES, '')
  const basis = run.simulatedProducts > 0 ? 'simulated-prices-and-costs' : 'simulated-costs'
  return `recommendations-run-${run.id}-${slug === '' ? 'strategy' : slug}-${basis}.csv`
}
