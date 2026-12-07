import { higherOf } from '@/core/compare/overview'

/**
 * The shading of a pair of prices, as on the reference screens: the higher of
 * the two in deep blue, the lower in pale blue. Equal prices, or a pair with a
 * side missing, are not shaded. The colour only repeats what the numbers say.
 */

export const HIGHER = 'bg-us text-us-foreground font-semibold'
export const LOWER = 'bg-us-soft text-us-soft-foreground'

export type PairShade = Readonly<{ left: string; right: string }>

const NONE: PairShade = Object.freeze({ left: '', right: '' })

export function shadePair(left: number | null, right: number | null): PairShade {
  const higher = higherOf(left, right)
  if (higher === null) return NONE
  return higher === 'left' ? { left: HIGHER, right: LOWER } : { left: LOWER, right: HIGHER }
}
