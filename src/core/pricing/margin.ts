import { BPS_SCALE, divideRounded, ratioBps } from '../money/money'

/**
 * Margin is gross margin on price: (price − unit cost) ÷ price (design doc
 * 10.2). Everything here is integer cents and integer basis points.
 */

/** True when the price leaves at least the floor margin. Exact: no rounded percentage is compared. */
export function meetsFloor(priceCents: number, unitCostCents: number, floorMarginBps: number): boolean {
  return priceCents * (BPS_SCALE - floorMarginBps) >= unitCostCents * BPS_SCALE
}

/** The smallest cent price whose margin is at or above the floor. */
export function floorPriceCents(unitCostCents: number, floorMarginBps: number): number {
  return divideRounded(unitCostCents * BPS_SCALE, BPS_SCALE - floorMarginBps, 'ceil')
}

/** Margin in basis points of the price, for showing. The price must be positive. */
export function marginBps(priceCents: number, unitCostCents: number): number {
  return ratioBps(priceCents - unitCostCents, priceCents)
}
