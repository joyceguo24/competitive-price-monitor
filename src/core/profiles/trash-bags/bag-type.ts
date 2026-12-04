import { canonicalizeText } from '@/core/text/text'
import { gallonsOf, type BagType } from './vocabulary'

/**
 * Reads what a bag is sold for. Rules run in order and the first that applies
 * gives the type, most specific first: a compactor or paper bag is that
 * whatever else the title says, "Trash & Leaf Clean-Up Bags" are contractor
 * bags, "Small Kitchen" bags are small and "Recycling Tall Kitchen" bags are
 * recycling bags. Size words come last because every type comes in sizes.
 */

const LAWN = String.raw`\b(?:lawn|leaf|leaves|yard|refuse)\b`
const PAPER = String.raw`\b(?:paper|kraft)\b`

const TYPE_RULES: readonly (readonly [BagType, RegExp])[] = [
  ['compactor', /\bcompactor\b/],
  ['paper_lawn', new RegExp(`${PAPER}(?=.*${LAWN})|${LAWN}(?=.*${PAPER})`)],
  ['contractor', /\bcontractors?\b|\bclean[- ]?up\b|\bconstruction\b|\bdemolition\b|\bdebris\b|\brubble\b/],
  ['lawn_and_leaf', /\blawn\b|\bleaf\b|\bleaves\b|\byard\b/],
  // "Recycled plastic" is what a bag is made of, not what it is for.
  ['recycling', /\brecycling\b|\brecycle\b/],
  ['small', /\bsmall\b|\bmedium\b|\bwaste ?baskets?\b|\bbathroom\b/],
  ['kitchen', /\bkitchen\b/],
  ['large', /\b(?:x-?)?large\b|\bxl\b|\boutdoor\b|\bsuper[- ]size\b|\bdrums?\b/],
]

/** The type the text names, or null. */
export function findBagType(text: string): BagType | null {
  const canonical = canonicalizeText(text)
  return TYPE_RULES.find(([, pattern]) => pattern.test(canonical))?.[0] ?? null
}

const SMALL_UP_TO_GALLONS = 10
/** "Tall kitchen" is the trade's name for a 13-gallon bag. */
const KITCHEN_GALLONS = 13
const LARGE_FROM_GALLONS = 30

/**
 * The type a capacity implies when nothing names one. Bags sold for a special
 * use (contractor, lawn and leaf, recycling, compactor) say so in their names,
 * because that is how they are sold; a bag that names no use is a general one
 * of its size: small up to 10 gallons, kitchen at 13, large from 30. Between
 * those, a capacity implies nothing.
 */
export function typeOfCapacity(capacity: string): BagType | null {
  const gallons = gallonsOf(capacity)
  if (gallons === null) return null
  if (gallons <= SMALL_UP_TO_GALLONS) return 'small'
  if (gallons === KITCHEN_GALLONS) return 'kitchen'
  return gallons >= LARGE_FROM_GALLONS ? 'large' : null
}
