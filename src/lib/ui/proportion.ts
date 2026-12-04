/** Percentages for bars and gauges: always a finite number from 0 to 100, so a bar never overflows or breaks. */

const FULL = 100
const MIDDLE = 50

const clampPercent = (value: number): number => (Number.isFinite(value) ? Math.min(FULL, Math.max(0, value)) : 0)

/** The part as a percentage of the whole. Nothing for an empty or unknown whole. */
export function shareOf(part: number, whole: number | null): number {
  if (whole === null || whole <= 0) return 0
  return clampPercent((part / whole) * FULL)
}

export type Scale = Readonly<{ min: number; max: number }>

/** Where a value sits between the two ends of a scale, as a percentage. A value off the scale stops at its end. */
export function positionOnScale(value: number, scale: Scale): number {
  const width = scale.max - scale.min
  if (width <= 0) return MIDDLE
  return clampPercent(((value - scale.min) / width) * FULL)
}

/** Each count's share of their total, in the order given, for a stacked bar. A count below nothing counts as nothing. */
export function splitShares(counts: readonly number[]): readonly number[] {
  const kept = counts.map((count) => Math.max(0, count))
  const total = kept.reduce((sum, count) => sum + count, 0)
  return kept.map((count) => shareOf(count, total))
}
