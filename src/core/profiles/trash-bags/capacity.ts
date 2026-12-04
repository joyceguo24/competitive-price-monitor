import { canonicalizeText } from '@/core/text/text'
import { capacityKey, isSingleCapacity, MULTIPLE, rangeCovers, rangeKey } from './vocabulary'

/**
 * Reads a bag's capacity out of free text: "13 Gal.", "13-Gallon", "13gal",
 * "2.6 Gal". A number counts only beside a gallon word, so a count, a
 * thickness or a dimension ("80 Ct", "3 mil", "33 in.") is never read as one.
 * Rules run longest first and each match is blanked out before the next, so
 * the 33 of "30-33 Gal." is not read again as a capacity of its own.
 */

const NUMBER = String.raw`(\d{1,3}(?:\.\d{1,2})?)`
/** A number that stands alone: not part of a word, a model number, a decimal, a fraction or a range already read. */
const START = String.raw`(?<![a-z0-9.,/])(?<!\d-)`
const UNIT = String.raw`\s*-?\s*(?:gallons?|gals?)\.?(?![a-z])`
const TO = String.raw`\s*(?:-|to)\s*`
/** Two capacities sold together: "4 & 8 Gal.", "13/30 Gal.". */
const AND = String.raw`\s*(?:&|and|/|\+)\s*`

type CapacityRule = Readonly<{ pattern: RegExp; read: (match: RegExpMatchArray) => readonly (string | null)[] }>

const rule = (source: string, read: CapacityRule['read']): CapacityRule => ({ pattern: new RegExp(source, 'g'), read })
const gallons = (match: RegExpMatchArray, group: number): number => Number(match[group])

const CAPACITY_RULES: readonly CapacityRule[] = [
  // "30 Gal. - 33 Gal.", "30-33 Gal.", "30 to 33 Gallon": one bag, sold as fitting a range of cans.
  rule(`${START}${NUMBER}${UNIT}${TO}${NUMBER}${UNIT}`, (match) => [rangeKey(gallons(match, 1), gallons(match, 2))]),
  rule(`${START}${NUMBER}${TO}${NUMBER}${UNIT}`, (match) => [rangeKey(gallons(match, 1), gallons(match, 2))]),
  rule(`${START}${NUMBER}${AND}${NUMBER}${UNIT}`, (match) => [capacityKey(gallons(match, 1)), capacityKey(gallons(match, 2))]),
  rule(`${START}${NUMBER}${UNIT}`, (match) => [capacityKey(gallons(match, 1))]),
]

type Scan = Readonly<{ text: string; found: readonly string[] }>

function applyRule(scan: Scan, capacityRule: CapacityRule): Scan {
  const matches = [...scan.text.matchAll(capacityRule.pattern)]
  if (matches.length === 0) return scan
  const keys = matches.flatMap(capacityRule.read).filter((key): key is string => key !== null)
  return { text: scan.text.replace(capacityRule.pattern, (matched) => ' '.repeat(matched.length)), found: [...scan.found, ...keys] }
}

/** Every capacity the text names, distinct, in the order the rules found them. */
export function findCapacities(text: string): readonly string[] {
  const scan = CAPACITY_RULES.reduce(applyRule, { text: canonicalizeText(text), found: [] })
  return [...new Set(scan.found)]
}

/**
 * One capacity, `multiple` for an assortment, or null when none is named. A
 * range that covers the one capacity named is the cans the bag fits ("13 Gal.
 * … Fits 13-16 Gal. Cans"), not a second size in the pack.
 */
export function capacitySaid(found: readonly string[]): string | null {
  const [first] = found
  if (found.length <= 1) return first ?? null
  const singles = found.filter(isSingleCapacity)
  const [only] = singles
  const isOneSize = singles.length === 1 && only !== undefined && found.every((key) => key === only || rangeCovers(key, only))
  return isOneSize ? only : MULTIPLE
}

/** Words that say a pack holds bags of several sizes. "Variety pack" alone is often scents, so it is not one. */
const ASSORTMENT = /\b(?:assorted|mixed|various|multiple)\s+sizes\b|\bmulti[- ]?sizes?\b|\bvariety\s+of\s+sizes\b/

export const namesAssortment = (text: string): boolean => ASSORTMENT.test(canonicalizeText(text))

/**
 * "Tall kitchen" is the trade's name for the 13-gallon bag (Glad, Hefty and
 * Home Depot's HDX sell their 13-gallon bags under it), as "Double A" names a
 * battery size. It is read only when no capacity is stated in gallons, which
 * wins: Fleet Farm sells a "30 Gal Tall Kitchen" bag.
 */
const TALL_KITCHEN = /\btall kitchen\b/
const TALL_KITCHEN_CAPACITY = capacityKey(13)

/** The capacity a title states: one, `multiple` for an assortment, or null. */
export function capacityInTitle(title: string): string | null {
  if (namesAssortment(title)) return MULTIPLE
  const stated = capacitySaid(findCapacities(title))
  return stated ?? (TALL_KITCHEN.test(canonicalizeText(title)) ? TALL_KITCHEN_CAPACITY : null)
}

const BARE = new RegExp(`^${NUMBER}$`)
const BARE_RANGE = new RegExp(`^${NUMBER}${TO}${NUMBER}$`)

const keysOf = (keys: readonly (string | null)[]): readonly string[] => keys.filter((key): key is string => key !== null)

/**
 * Reads the value of a specification table's capacity row. The row is in
 * gallons by its name, so a bare number or range is a capacity there, where
 * a title would need the unit.
 */
export function capacityOfSpecValue(value: string): readonly string[] {
  const text = canonicalizeText(value)
  const inText = findCapacities(text)
  if (inText.length > 0) return inText
  const range = BARE_RANGE.exec(text)
  if (range !== null) return keysOf([rangeKey(gallons(range, 1), gallons(range, 2))])
  const bare = BARE.exec(text)
  return bare === null ? [] : keysOf([capacityKey(gallons(bare, 1))])
}
