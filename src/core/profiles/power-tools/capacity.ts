import { canonicalizeText } from '@/core/text/text'
import { AMP_HOUR_CLASSES, OTHER, type AmpHourClass } from './vocabulary'

/**
 * Battery capacity in amp-hours, read from a title's words or a
 * specification value. DeWalt writes "5.0Ah"; Milwaukee writes its pack
 * grade before the rating ("XC5.0", "CP2.0", "HD12.0"). A FLEXVOLT pack is
 * rated at both its voltages ("9.0Ah/3.0Ah"); the first, at 20 V, is the one
 * both stores list it by.
 */

const NUMBER = String.raw`(?<![\d.])(\d{1,2}(?:\.\d)?)`
const RATINGS: readonly RegExp[] = [
  new RegExp(String.raw`${NUMBER} ?a ?h(?:rs?)?\b`, 'g'),
  new RegExp(String.raw`${NUMBER} ?amp ?hours?\b`, 'g'),
  // "CP2.5Ah": the grade's number runs to its decimals, not to the first word break.
  /\b(?:xc|cp|hd) ?(\d{1,2}(?:\.\d)?)(?![\d.])/g,
]
/** The second rating of a pack rated at two voltages: "9.0ah 3.0ah". */
const SECOND_RATING = /(?<![\d.])(\d{1,2}(?:\.\d)? ?ah) \d{1,2}(?:\.\d)? ?ah\b/g
/** A decimal standing alone, that is not a voltage, current, weight or length: "M12 REDLITHIUM 3.0 Compact Battery Pack". */
const BARE_RATING = /(?<![\d.])(\d{1,2}\.\d)(?![\d.])(?! ?(?:v|volts?|amps?|in|inch(?:es)?|mm|cm|ft|lbs?|oz|gal|kg|w)\b)/g

const distinctRatings = (ratings: readonly number[]): readonly number[] => [...new Set(ratings.filter((rating) => rating > 0))]

/** The distinct ratings named, in the order the patterns find them. */
export function findAmpHours(words: string): readonly number[] {
  const text = words.replace(SECOND_RATING, '$1')
  return distinctRatings(RATINGS.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => Number(match[1]))))
}

/**
 * A pack's ratings. Milwaukee sometimes leaves out the "Ah" ("REDLITHIUM 3.0
 * Compact"); on a pack, a bare decimal is then its rating. Read only for a
 * pack: on a tool, "4.5 in." or "5.5 Amp" would be read.
 */
export function findPackRatings(words: string): readonly number[] {
  const rated = findAmpHours(words)
  return rated.length > 0 ? rated : distinctRatings([...words.matchAll(BARE_RATING)].map((match) => Number(match[1])))
}

export const formatAmpHours = (value: number): string => `${value.toFixed(1)} Ah`

const isAmpHourClass = (value: string): value is AmpHourClass => (AMP_HOUR_CLASSES as readonly string[]).includes(value)

/** One rating's class; a rating outside the list, or several ratings, is `other`. Null when none is named. */
export function ampHourClassOf(ratings: readonly number[]): AmpHourClass | typeof OTHER | null {
  const [only] = ratings
  if (only === undefined) return null
  const name = `${only.toFixed(1).replace('.', '_')}ah`
  return ratings.length === 1 && isAmpHourClass(name) ? name : OTHER
}

const SPEC_RATING = /^(\d{1,2}(?:\.\d+)?)\s*(?:ah|amp ?hours?)?$/

/** A specification row's value: "5", "5.0", "5.0 Ah". Zero, as a bare tool's row reads, is no rating. */
export function ampHoursFromSpecValue(value: string): number | null {
  const digits = SPEC_RATING.exec(canonicalizeText(value))?.[1]
  const rating = digits === undefined ? 0 : Number(digits)
  return rating > 0 ? rating : null
}
