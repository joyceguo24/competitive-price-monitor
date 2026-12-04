import { canonicalizeText } from '@/core/text/text'
import type { Technology } from './brightness'
import { onlyValue } from './lists'
import type { DetailKey } from './vocabulary'

/**
 * The facts a bulb's listing gives beside the three keys: shown on the
 * product's page, never matched. Values are written as a person reads them
 * ("Yes", "LED", "2900 K"), and a fact the listing does not give is left out.
 */

export type DetailFacts = Readonly<{
  title: string
  lumens: number | null
  actualWatts: number | null
  /** From the specification table; the title is asked when it is null. */
  dimmable: 'yes' | 'no' | null
  technology: Technology | null
  /** From the specification table; the title is asked when it is null. */
  lifeHours: number | null
  kelvin: number | null
  shapeCode: string | null
}>

const TECHNOLOGY_WORDS: Readonly<Record<Technology, string>> = {
  led: 'LED',
  cfl: 'CFL',
  halogen: 'Halogen',
  incandescent: 'Incandescent',
  fluorescent: 'Fluorescent',
  hid: 'HID',
}

const SMART = /\bsmart\b|wi-?fi|bluetooth|zigbee|z-wave|\bmatter\b|alexa|google\s+home|homekit|\bcync\b|\bc\s+by\s+ge\b/
const NOT_DIMMABLE = /non[- ]?dimmable|not\s+dimmable/
const DIMMABLE = /\bdimmable\b/
const LIFE_HOURS = /(?<![a-z0-9.,])(\d{1,3}(?:,\d{3})+|\d{3,6})\s?-?\s?(?:hours?|hrs?)(?![a-z])/
const FINISHES: readonly (readonly [RegExp, string])[] = [
  [/\bclear\b|\bclr\b/, 'Clear'],
  [/\bfrost(?:ed)?\b|\bsatin\b|\bwhite\s+glass\b/, 'Frosted'],
  [/\bamber\b/, 'Amber'],
]
const FEATURES: readonly (readonly [RegExp, string])[] = [
  [/dusk[- ]to[- ]dawn/, 'Dusk to dawn'],
  [/motion[- ](?:sens|activated)/, 'Motion sensing'],
  [/battery[- ]backup/, 'Battery backup'],
  [/rough[- ]service|saf-t-gard|shatter/, 'Rough service'],
]

function dimmableIn(title: string): 'yes' | 'no' | null {
  if (NOT_DIMMABLE.test(title)) return 'no'
  return DIMMABLE.test(title) ? 'yes' : null
}

function lifeHoursIn(title: string): number | null {
  const digits = title.match(LIFE_HOURS)?.[1]
  return digits === undefined ? null : Number(digits.replace(/,/g, ''))
}

const words = (value: number | null, write: (value: number) => string = String): string | null => (value === null ? null : write(value))
const namedIn = (title: string, table: readonly (readonly [RegExp, string])[]): readonly string[] => table.filter(([pattern]) => pattern.test(title)).map(([, name]) => name)

export function buildDetails(facts: DetailFacts): Readonly<Record<string, string>> {
  const title = canonicalizeText(facts.title)
  const dimmable = facts.dimmable ?? dimmableIn(title)
  const features = namedIn(title, FEATURES)
  // A title naming two finishes is an assortment or unclear: no finish is kept.
  const finishes = namedIn(title, FINISHES)
  const entries: readonly (readonly [DetailKey, string | null])[] = [
    ['lumens', words(facts.lumens)],
    ['watts', words(facts.actualWatts)],
    ['dimmable', dimmable === null ? null : dimmable === 'yes' ? 'Yes' : 'No'],
    ['technology', facts.technology === null ? null : TECHNOLOGY_WORDS[facts.technology]],
    ['smart', SMART.test(title) ? 'Yes' : null],
    ['life_hours', words(facts.lifeHours ?? lifeHoursIn(title))],
    ['colour_temperature', words(facts.kelvin, (kelvin) => `${kelvin} K`)],
    ['shape', facts.shapeCode],
    ['finish', onlyValue(finishes)],
    ['feature', features.length === 0 ? null : features.join(', ')],
  ]
  return Object.fromEntries(entries.filter((entry): entry is readonly [DetailKey, string] => entry[1] !== null))
}
