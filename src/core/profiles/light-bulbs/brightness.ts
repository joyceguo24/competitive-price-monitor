import { canonicalizeText } from '@/core/text/text'
import { distinct, onlyValue } from './lists'
import { EQUIVALENT_WATTS, isBrightnessValue, threeWayValue, wattsValue } from './vocabulary'

/**
 * A bulb's brightness, as the wattage of the incandescent bulb it matches. An
 * LED or CFL bulb states it as an equivalent ("60-Watt Equivalent", "60W
 * Replacement"); an incandescent or halogen bulb's own wattage is its
 * brightness. A bare wattage on an LED bulb is ambiguous: Fleet Farm names GE's
 * bulbs both ways ("GE 60W LED Soft White" is the equivalent, "GE 10W A21 LED"
 * the bulb's own draw). It is read as the equivalent only when it is one an LED
 * bulb is sold as, at least 25 W, and the title also names a shape or a colour;
 * otherwise it is kept as a detail and the brightness stays unknown.
 */

export const TECHNOLOGIES = ['led', 'cfl', 'halogen', 'incandescent', 'fluorescent', 'hid'] as const
export type Technology = (typeof TECHNOLOGIES)[number]

/** Most specific first: an LED bulb that replaces a halogen one is an LED bulb, a compact fluorescent is not a tube. */
const TECHNOLOGY_PATTERNS: readonly (readonly [RegExp, Technology])[] = [
  [/\bled\b/, 'led'],
  [/\bcfl\b|compact fluorescent|mini[- ]twist|\bspiral\b/, 'cfl'],
  [/halogen/, 'halogen'],
  [/incandescent|\binc\b/, 'incandescent'],
  [/fluorescent/, 'fluorescent'],
  [/\bhid\b|metal[- ]halide|\bsodium\b|\bmercury\b|multi-vapou?r/, 'hid'],
]

export function findTechnology(text: string): Technology | null {
  const canonical = canonicalizeText(text)
  return TECHNOLOGY_PATTERNS.find(([pattern]) => pattern.test(canonical))?.[1] ?? null
}

const START = String.raw`(?<![a-z0-9.])`
const WATTS = String.raw`(?:w|watts?)`
/** A wattage ends the token, and is not "w/" (with). */
const NOT_AFTER = String.raw`(?![a-z0-9/])`
const EQUIVALENT = String.raw`(?:equivalent|equiv|eq|replacement)(?![a-z])`
const THREE = String.raw`${START}(\d{1,3})\s?w?\s?[/-]\s?(\d{1,3})\s?w?\s?[/-]\s?(\d{1,3})\s?-?\s?${WATTS}${NOT_AFTER}`

const pattern = (source: string): RegExp => new RegExp(source, 'g')

const THREE_EQUIVALENT = pattern(String.raw`${THREE}\s?-?\s?${EQUIVALENT}`)
const THREE_BARE = pattern(THREE)
const ONE_EQUIVALENT: readonly RegExp[] = [
  pattern(String.raw`${START}(\d{1,3})\s?-?\s?${WATTS}${NOT_AFTER}\s?-?\s?${EQUIVALENT}`),
  pattern(String.raw`(?:\breplaces?|\bequivalent\s+to|\bequal\s+to)\s+(?:an?\s+)?(\d{1,3})\s?-?\s?${WATTS}${NOT_AFTER}`),
]
const ONE_BARE = pattern(String.raw`${START}(\d{1,3}(?:\.\d{1,2})?)\s?-?\s?${WATTS}${NOT_AFTER}`)

const blank = (text: string, patterns: readonly RegExp[]): string => patterns.reduce((rest, each) => rest.replace(each, (matched) => ' '.repeat(matched.length)), text)
const threesIn = (text: string, each: RegExp): readonly (readonly number[])[] => [...text.matchAll(each)].map((match) => [match[1], match[2], match[3]].map(Number))
const onesIn = (text: string, patterns: readonly RegExp[]): readonly number[] => patterns.flatMap((each) => [...text.matchAll(each)].map((match) => Number(match[1])))
const valid = (values: readonly string[]): readonly string[] => distinct(values.filter(isBrightnessValue))

type Bare = Readonly<{ value: string; largest: number }>

/** What bare wattages say about brightness, given the bulb's technology. */
function bareBrightness(threes: readonly (readonly number[])[], ones: readonly number[], technology: Technology | null, hasContext: boolean): string | null {
  if (technology === 'cfl' || technology === 'fluorescent' || technology === 'hid') return null
  const candidates: readonly Bare[] = [
    ...threes.map((watts) => ({ value: threeWayValue(watts), largest: Math.max(...watts) })),
    ...ones.filter(Number.isInteger).map((watts) => ({ value: wattsValue(watts), largest: watts })),
  ]
  const usable = technology === 'led' ? candidates.filter((each) => hasContext && each.largest >= 25 && EQUIVALENT_WATTS.includes(each.largest)) : candidates
  return onlyValue(valid(usable.map((each) => each.value)))
}

export type WattageFound = Readonly<{
  /** A brightness of the vocabulary, or null when the title does not settle one. */
  brightness: string | null
  /** The bulb's own draw, when the title gives exactly one. */
  actualWatts: number | null
}>

/**
 * Reads a title's wattages. `hasContext` says the title also names a shape or
 * a light colour, which a bare LED wattage needs to be read as an equivalent.
 */
export function readWattage(title: string, technology: Technology | null, hasContext: boolean): WattageFound {
  const text = canonicalizeText(title)
  const equivalents = valid([...threesIn(text, THREE_EQUIVALENT).map(threeWayValue), ...onesIn(blank(text, [THREE_EQUIVALENT]), ONE_EQUIVALENT).map(wattsValue)])
  const rest = blank(text, [THREE_EQUIVALENT, ...ONE_EQUIVALENT])
  const ones = onesIn(blank(rest, [THREE_BARE]), [ONE_BARE]).filter((watts) => watts > 0)
  const fromBare = equivalents.length === 0 ? bareBrightness(threesIn(rest, THREE_BARE), ones, technology, hasContext) : null
  // A bare LED wattage read as the equivalent is not the bulb's own draw.
  const usedAsEquivalent = technology === 'led' ? fromBare : null
  return {
    brightness: equivalents.length === 0 ? fromBare : onlyValue(equivalents),
    actualWatts: onlyValue(distinct(ones.filter((watts) => wattsValue(watts) !== usedAsEquivalent))),
  }
}

const LUMENS = /(?<![a-z0-9.,])(\d{1,3}(?:,\d{3})+|\d{1,6})\s?-?\s?(?:lumens?|lm)(?![a-z])/

/** The light output a text states, in lumens. */
export function findLumens(text: string): number | null {
  const digits = canonicalizeText(text).match(LUMENS)?.[1]
  const lumens = digits === undefined ? 0 : Number(digits.replace(/,/g, ''))
  return lumens > 0 ? lumens : null
}

/**
 * The lumen ranges within which the Federal Trade Commission lets a general
 * service bulb claim an incandescent equivalent (16 CFR 305). They hold for
 * bulbs that light all round (A shapes), not for reflectors or candles.
 */
const LUMEN_CLASSES: readonly Readonly<{ min: number; max: number; watts: number }>[] = [
  { min: 310, max: 749, watts: 40 },
  { min: 750, max: 1049, watts: 60 },
  { min: 1050, max: 1489, watts: 75 },
  { min: 1490, max: 2600, watts: 100 },
  { min: 2601, max: 3300, watts: 150 },
]

export function brightnessOfLumens(lumens: number): string | null {
  const found = LUMEN_CLASSES.find((each) => lumens >= each.min && lumens <= each.max)
  return found === undefined ? null : wattsValue(found.watts)
}
