import type { HistogramBin } from '@/core/compare/overview'

const BPS_PER_PERCENT = 100

const pct = (bps: number): string => `${bps / BPS_PER_PERCENT > 0 ? '+' : ''}${bps / BPS_PER_PERCENT}%`

/** "Below -30%", "-5% to 0%", "+30% or more". */
export function binLabel(bin: HistogramBin): string {
  if (bin.fromBps === null) return `Below ${pct(bin.toBps ?? 0)}`
  if (bin.toBps === null) return `${pct(bin.fromBps)} or more`
  return `${pct(bin.fromBps)} to ${pct(bin.toBps)}`
}
