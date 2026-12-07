import { canonicalizeText } from '@/core/text/text'
import type { Technology } from './brightness'
import { distinct, onlyValue } from './lists'
import { KELVIN_CLASSES } from './vocabulary'

/**
 * A bulb's light colour. A stated colour temperature wins over a colour word,
 * and a light that can be adjusted or changed wins over both: an RGBW bulb that
 * also gives "2700K" for its white is a colour-changing bulb.
 *
 * Only the colour words whose meaning does not vary are read: soft white is
 * 2700 K, daylight 5000 K, cool white 4000 K, GE's warm candle light amber.
 * "Bright white" and "warm white" mean 3000 K at one maker and 3500 K or
 * 2700 K at another, so they say nothing. On a halogen bulb "soft white" is a
 * frosted finish, and a fluorescent "daylight" is often 6500 K, so neither is
 * read there.
 */

export function colourOfKelvin(kelvin: number): string | null {
  return KELVIN_CLASSES.find((each) => kelvin >= each.min && kelvin <= each.max)?.value ?? null
}

const KELVIN_RANGE = /(?<![a-z0-9.])(\d{4})\s?k?\s?(?:-|to|\/)\s?(\d{4})\s?-?\s?(?:k|kelvin)(?![a-z0-9])/g
const KELVIN = /(?<![a-z0-9.])(\d{4})\s?-?\s?(?:k|kelvin)(?![a-z0-9])/g
const PLAIN_KELVIN = /^(\d{4})(?:\.0+)?$/

/** Light that is not one fixed white, most capable first. */
const CAPABILITIES: readonly (readonly [RegExp, string])[] = [
  [
    /colou?r[- ]chang|full[- ]colou?r|\bmulti[- ]?colou?r|\brgb(?:w|cw|ww|tw|ic)?\b|colou?r\s+ambiance|white\s+(?:and|&)\s+colou?r|colou?r\s+(?:and|&)\s+(?:tunable\s+)?white/,
    'colour_changing',
  ],
  [/tunable|adjustable\s+white|white\s+ambiance/, 'tunable'],
  [/selectable|switchable|\b\d\s?cct\b|colou?r\s+select/, 'selectable'],
]

type WhiteWord = Readonly<{ pattern: RegExp; value: string; notFor: readonly Technology[] }>

const WHITE_WORDS: readonly WhiteWord[] = [
  { pattern: /soft[- ]white|\bsw\b/, value: '2700k', notFor: ['halogen'] },
  { pattern: /\bday[- ]?light\b/, value: '5000k', notFor: ['cfl', 'fluorescent'] },
  { pattern: /cool[- ]white/, value: '4000k', notFor: [] },
  { pattern: /warm[- ]candle[- ]?light|\bcandlelight\b/, value: '2200k', notFor: [] },
]

const BLACK_LIGHT = /black[- ]?light|\bultraviolet\b/
const FIXED_COLOUR = /\b(?:red|orange|yellow|green|blue|pink|purple)\b/g

function readKelvins(canonical: string): readonly number[] {
  const ranges = [...canonical.matchAll(KELVIN_RANGE)].flatMap((match) => [Number(match[1]), Number(match[2])])
  const singles = [...canonical.replace(KELVIN_RANGE, ' ').matchAll(KELVIN)].map((match) => Number(match[1]))
  return [...ranges, ...singles]
}

/** The one colour temperature a text states, in kelvin: a title's "2900K" or a specification row's "2700". */
export function findKelvin(text: string): number | null {
  const canonical = canonicalizeText(text)
  const plain = PLAIN_KELVIN.exec(canonical)?.[1]
  return plain === undefined ? onlyValue(distinct(readKelvins(canonical))) : Number(plain)
}

function whiteOrColour(canonical: string, technology: Technology | null): string | null {
  const whites = distinct(WHITE_WORDS.filter((word) => word.pattern.test(canonical) && (technology === null || !word.notFor.includes(technology))).map((word) => word.value))
  if (whites.length > 0) return onlyValue(whites)
  if (BLACK_LIGHT.test(canonical)) return 'black_light'
  return onlyValue(distinct([...canonical.matchAll(FIXED_COLOUR)].map((match) => match[0])))
}

export function findColour(text: string, technology: Technology | null): string | null {
  const canonical = canonicalizeText(text)
  const capability = CAPABILITIES.find(([pattern]) => pattern.test(canonical))?.[1]
  if (capability !== undefined) return capability
  const classes = distinct(readKelvins(canonical).map(colourOfKelvin).filter((value): value is string => value !== null))
  // Several colour temperatures that no word explains: a mixed pack or a range, not one colour.
  if (classes.length > 0) return onlyValue(classes)
  return whiteOrColour(canonical, technology)
}

/** A specification row's colour: a bare number of kelvin, or the words a title would use. */
export function colourOfSpecValue(value: string, technology: Technology | null): string | null {
  const plain = PLAIN_KELVIN.exec(canonicalizeText(value))?.[1]
  return plain === undefined ? findColour(value, technology) : colourOfKelvin(Number(plain))
}
