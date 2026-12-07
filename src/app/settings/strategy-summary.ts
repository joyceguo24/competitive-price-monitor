import type { StrategyParams } from '@/core/pricing/strategy-params'
import { percentText } from '../_pricing/format'
import { MATCH_TYPE_LABELS } from '../matches/labels'

/** One strategy version in a line: the limits on a price, then which comparisons may move it. */

export function strategySummary(params: StrategyParams): string {
  const endings = params.allowed_endings.map((ending) => `.${String(ending).padStart(2, '0')}`).join(' or ')
  const limits = `${percentText(params.floor_margin_bps)} margin floor, at most ${percentText(params.max_change_bps)} change per run, prices end in ${endings === '' ? 'any cents' : endings}`
  const actsOn = params.eligible_match_types.map((type) => MATCH_TYPE_LABELS[type].toLowerCase()).join('; ')
  const doubt = params.hold_price_in_doubt ? 'holds ours' : 'moves ours, with a note'
  return `${limits}. Acts on: ${actsOn}. A competitor price in doubt ${doubt}.`
}
