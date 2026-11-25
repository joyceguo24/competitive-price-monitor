/**
 * A hand-entered price that differs a lot from the last one recorded is more
 * often a slipped decimal than a real change, so it is held for confirmation
 * (design doc 13). The move is measured against the earlier price.
 */

const BPS = 10_000

export function isLargePriceMove(previousCents: number, currentCents: number, thresholdBps: number): boolean {
  if (!Number.isSafeInteger(previousCents) || !Number.isSafeInteger(currentCents) || previousCents <= 0 || currentCents < 0) {
    throw new RangeError('Prices must be whole cents, and the earlier one above zero')
  }
  return Math.abs(currentCents - previousCents) * BPS > previousCents * thresholdBps
}
