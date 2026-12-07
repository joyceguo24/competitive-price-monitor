import { BPS_SCALE, cents, ratioBps, scaleCents } from '../money/money'

/** Price arithmetic for a comparison (design doc 9.3). Integer cents and basis points throughout. */

/** The competitor's price for our pack size: their price x our pack ÷ their pack, rounded half up. */
export function equivalentPriceCents(competitorPriceCents: number, ourPack: number, theirPack: number): number {
  return scaleCents(cents(competitorPriceCents), ourPack, theirPack, 'half_away_from_zero')
}

/** Their pack size divided by ours, in basis points. */
export function packRatioBps(ourPack: number, theirPack: number): number {
  return ratioBps(theirPack, ourPack)
}

/** True when their pack size divided by ours lies within the bounds. Exact: no rounded ratio is compared. */
export function isPackRatioWithin(ourPack: number, theirPack: number, bounds: Readonly<{ min: number; max: number }>): boolean {
  return theirPack * BPS_SCALE >= ourPack * bounds.min && theirPack * BPS_SCALE <= ourPack * bounds.max
}

export type Gap = Readonly<{ gapCents: number; gapBps: number; position: 'cheaper' | 'parity' | 'pricier' }>

/**
 * Our price against the competitor's equivalent price. The gap is ours minus
 * theirs, also in basis points of theirs; below `parityBps` it is parity.
 */
export function priceGap(selfPriceCents: number, competitorEquivCents: number, parityBps: number): Gap {
  const gapCents = selfPriceCents - competitorEquivCents
  const isParity = gapCents === 0 || Math.abs(gapCents) * BPS_SCALE < competitorEquivCents * parityBps
  return { gapCents, gapBps: ratioBps(gapCents, competitorEquivCents), position: isParity ? 'parity' : gapCents < 0 ? 'cheaper' : 'pricier' }
}
