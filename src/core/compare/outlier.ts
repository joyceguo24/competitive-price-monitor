import { BPS_SCALE } from '../money/money'
import type { OutlierFinding, OutlierRules } from './types'

/**
 * The outlier check: is a competitor's price out of line with the same
 * product's other pack sizes in the same store?
 *
 * A larger pack costs less a unit (about 12% for each doubling at Home
 * Depot), so only packs of a similar size are compared, and the price must
 * lie beyond the threshold from every one of them, on the same side. One
 * nearby pack cannot say which of the two prices is the odd one, so it marks
 * the comparison without stopping it; two or more that agree stop it.
 */

export type PackPrice = Readonly<{ priceCents: number; packCount: number }>

/** True when `left` costs more a unit than `right` by more than the threshold. */
const isFarAbove = (left: PackPrice, right: PackPrice, thresholdBps: number): boolean =>
  left.priceCents * right.packCount * BPS_SCALE > right.priceCents * left.packCount * (BPS_SCALE + thresholdBps)

/** Per-unit price order, by cross-multiplication. */
const byUnitPrice = (left: PackPrice, right: PackPrice): number => left.priceCents * right.packCount - right.priceCents * left.packCount

export function findOutlier(subject: PackPrice, others: readonly PackPrice[], rules: OutlierRules): OutlierFinding | null {
  const { min, max } = rules.siblingPackRatioBps
  const nearby = others.filter((other) => other.packCount * BPS_SCALE >= subject.packCount * min && other.packCount * BPS_SCALE <= subject.packCount * max)
  if (nearby.length === 0) return null
  const isAboveAll = nearby.every((other) => isFarAbove(subject, other, rules.thresholdBps))
  const isBelowAll = nearby.every((other) => isFarAbove(other, subject, rules.thresholdBps))
  if (!isAboveAll && !isBelowAll) return null
  const sorted = [...nearby].sort(byUnitPrice)
  const nearest = isAboveAll ? sorted[sorted.length - 1] : sorted[0]
  return {
    direction: isAboveAll ? 'above' : 'below',
    siblings: nearby.length,
    holds: nearby.length >= rules.minSiblingsToHold,
    nearestPriceCents: nearest.priceCents,
    nearestPackCount: nearest.packCount,
  }
}
