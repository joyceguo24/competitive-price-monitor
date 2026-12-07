/**
 * The values the trash bag profile writes into the three keys matching reads
 * (`src/core/profiles/types.ts`): `size` is the capacity, `chemistry` the bag
 * type and `rechargeable` the closure. Every value comes from here or is
 * `unknown`, so two products are compared only on values both sides spell
 * the same way.
 */

/**
 * What a bag is sold for. `small` holds wastebasket, small and medium bags
 * (about 2 to 10 gallons); `large` holds large, extra-large, outdoor and drum
 * bags sold for trash with no other use named. Paper lawn bags are a type of
 * their own: a paper sack is not the product a plastic lawn bag of the same
 * capacity is, and it has no closure.
 */
export const BAG_TYPES = ['kitchen', 'small', 'large', 'contractor', 'lawn_and_leaf', 'paper_lawn', 'compactor', 'recycling'] as const
export type BagType = (typeof BAG_TYPES)[number]

/**
 * How a bag closes. `twist_tie` is a bag without a closure of its own sold
 * with loose ties; `none` is one sold with neither (a paper lawn bag, a flat
 * top). Wing ties and quick ties are flap ties.
 */
export const CLOSURES = ['drawstring', 'flap_tie', 'twist_tie', 'handle_tie', 'none'] as const
export type Closure = (typeof CLOSURES)[number]

/** The capacity of a pack of bags of several capacities. Matching never reads it as a value (`src/core/match/rules.ts`). */
export const MULTIPLE = 'multiple'

/**
 * Why a product is not compared. Only positive reasons: a product is in
 * scope unless one applies, so a bag nothing is known about stays in scope
 * and is counted against the normalizer.
 */
export const SCOPE_REASONS = ['food_storage', 'pet_waste', 'other_bag', 'accessory', 'trash_can', 'bag_holder', 'decoration', 'other_product', 'multi_size'] as const
export type ScopeReason = (typeof SCOPE_REASONS)[number]

/** Facts kept beside the keys: shown on the product's page, never matched on. */
export const DETAIL_KEYS = ['scent', 'thickness_mil', 'colour', 'material'] as const
export type DetailKey = (typeof DETAIL_KEYS)[number]

/**
 * Capacity is in US gallons, the unit both retailers print. A key is the
 * number with its point as an underscore ("13_gal", "2_6_gal"), or the range
 * of cans a bag is sold as fitting ("30_to_33_gal"). The grammar is the
 * vocabulary: any capacity a title can state is a value, and two titles agree
 * only when they state the same one. Nothing above 100 gallons is a bag.
 */
const MAX_GALLONS = 100
const KEY = /^(\d+)(?:_(\d+))?(?:_to_(\d+)(?:_(\d+))?)?_gal$/

const isCapacity = (gallons: number): boolean => Number.isFinite(gallons) && gallons > 0 && gallons <= MAX_GALLONS
/** Two decimals at most: "13", "2.6", "2.65". */
const numberText = (gallons: number): string => String(Math.round(gallons * 100) / 100)
const keyPart = (gallons: number): string => numberText(gallons).replace('.', '_')

export function capacityKey(gallons: number): string | null {
  return isCapacity(gallons) ? `${keyPart(gallons)}_gal` : null
}

export function rangeKey(first: number, second: number): string | null {
  const [low, high] = first <= second ? [first, second] : [second, first]
  if (!isCapacity(low) || !isCapacity(high)) return null
  return keyPart(low) === keyPart(high) ? capacityKey(low) : `${keyPart(low)}_to_${keyPart(high)}_gal`
}

type Bounds = Readonly<{ low: number; high: number }>

function boundsOf(key: string): Bounds | null {
  const match = KEY.exec(key)
  if (match === null) return null
  const low = Number(`${match[1]}.${match[2] ?? '0'}`)
  return { low, high: match[3] === undefined ? low : Number(`${match[3]}.${match[4] ?? '0'}`) }
}

export const isCapacityKey = (key: string): boolean => boundsOf(key) !== null

export function isSingleCapacity(key: string): boolean {
  const bounds = boundsOf(key)
  return bounds !== null && bounds.low === bounds.high
}

/** A capacity's gallons; for a range, its upper end, the largest can it fits. */
export const gallonsOf = (key: string): number | null => boundsOf(key)?.high ?? null

/** Whether a range covers a capacity: "fits 13 to 16 gallon cans" beside "13 gal" names no second size. */
export function rangeCovers(range: string, capacity: string): boolean {
  const [outer, inner] = [boundsOf(range), boundsOf(capacity)]
  if (outer === null || inner === null || outer.low === outer.high) return false
  return inner.low >= outer.low && inner.high <= outer.high
}

/** "13 gal", "2.6 gal", "30–33 gal"; null for anything that is not a capacity. */
export function capacityLabel(key: string): string | null {
  const bounds = boundsOf(key)
  if (bounds === null) return null
  return bounds.low === bounds.high ? `${numberText(bounds.low)} gal` : `${numberText(bounds.low)}–${numberText(bounds.high)} gal`
}
