import { canonicalizeText } from '../text/text'
import type { Chemistry, Rechargeable, Size } from './types'

/**
 * Chemistry, the rechargeable flag and capacity, read from free text or from
 * a specification value (design doc 6.1). The word "lithium" alone does not
 * say whether a cell is a primary lithium cell or a rechargeable one, so it
 * is returned as `lithium` and settled with the rechargeable flag.
 */

export type ChemistryFound = Chemistry | 'lithium'

const CHEMISTRY_PATTERNS: readonly (readonly [RegExp, ChemistryFound])[] = [
  [/lithium[- ]ion|li-ion|lithium[- ]polymer|li-polymer|lifepo4/, 'li_ion'],
  [/ni-?mh\b|nickel[- ]metal/, 'nimh'],
  [/silver[- ]oxide/, 'silver_oxide'],
  [/zinc[- ]air/, 'zinc_air'],
  [/zinc[- ]carbon|carbon[- ]zinc|heavy[- ]duty/, 'zinc_carbon'],
  [/alkaline/, 'alkaline'],
  [/lithium/, 'lithium'],
]

/** The first chemistry named, most specific phrase first. Nickel-cadmium and lead-acid are not in the vocabulary. */
export function findChemistry(text: string): ChemistryFound {
  const canonical = canonicalizeText(text)
  return CHEMISTRY_PATTERNS.find(([pattern]) => pattern.test(canonical))?.[1] ?? 'unknown'
}

/** A plain "lithium" is lithium-ion when the cell is rechargeable, primary lithium when it is not, and unknown otherwise. */
export function settleLithium(found: ChemistryFound, rechargeable: Rechargeable): Chemistry {
  if (found !== 'lithium') return found
  if (rechargeable === 'yes') return 'li_ion'
  return rechargeable === 'no' ? 'lithium_primary' : 'unknown'
}

const NOT_RECHARGEABLE = /\b(?:non|not)[- ]?rechargeable|^no$/
const IS_RECHARGEABLE = /rechargeable|\brecharge\b|^yes$/

/** What the text says outright. A title that does not use the word says nothing. */
export function findRechargeable(text: string): Rechargeable {
  const canonical = canonicalizeText(text)
  if (NOT_RECHARGEABLE.test(canonical)) return 'no'
  return IS_RECHARGEABLE.test(canonical) ? 'yes' : 'unknown'
}

const RECHARGEABLE_BY_CHEMISTRY: Readonly<Record<Chemistry, Rechargeable>> = {
  alkaline: 'no',
  lithium_primary: 'no',
  zinc_carbon: 'no',
  silver_oxide: 'no',
  zinc_air: 'no',
  nimh: 'yes',
  li_ion: 'yes',
  unknown: 'unknown',
}

export const isRechargeableChemistry = (chemistry: Chemistry): Rechargeable => RECHARGEABLE_BY_CHEMISTRY[chemistry]

/** Either kind of lithium cell: what a plain "lithium" can turn out to be. */
export const isLithiumKind = (chemistry: Chemistry): boolean => chemistry === 'lithium_primary' || chemistry === 'li_ion'

/**
 * The chemistry a size name fixes by its standard letters: CR is lithium
 * manganese dioxide, LR is alkaline, SR is silver oxide; a 23A is alkaline.
 * AA, AAA, C, D and 9V come in several chemistries, so they say nothing.
 */
export function chemistryOfSize(size: Size): Chemistry {
  if (size.startsWith('CR')) return 'lithium_primary'
  if (size === 'LR44' || size === '23A') return 'alkaline'
  return size.startsWith('SR') ? 'silver_oxide' : 'unknown'
}

const CAPACITY_IN_TEXT = /(?<![a-z0-9.])(\d{2,5})\s*mah\b/
const CAPACITY_VALUE = /^\d{1,5}(?:\.\d+)?$/

/** A capacity in mAh: "800 mAh" in a title, or the bare number of a specification row. Zero is no capacity. */
export function findCapacityMah(text: string): number | null {
  const canonical = canonicalizeText(text)
  const digits = CAPACITY_VALUE.test(canonical) ? canonical : canonical.match(CAPACITY_IN_TEXT)?.[1]
  if (digits === undefined) return null
  const capacity = Math.round(Number(digits))
  return capacity > 0 ? capacity : null
}
