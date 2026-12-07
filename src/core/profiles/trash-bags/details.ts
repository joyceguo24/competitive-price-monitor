import { canonicalizeText } from '@/core/text/text'
import type { DetailKey } from './vocabulary'

/**
 * Facts a bag's page shows that matching does not read: scent, thickness,
 * colour and material. They are kept for the product's page and for a
 * person reviewing a pair, as short canonical text. A fact no source states
 * is left out, never guessed.
 */

export type Details = Readonly<Partial<Record<DetailKey, string>>>

type Words = readonly (readonly [RegExp, string])[]

/** Most specific first: "Mediterranean Lavender" before "Lavender", "Mountain Air" before the Clorox it is sold with. */
const SCENTS: Words = [
  [/\bunscented\b|\bfragrance[- ]free\b|\bscent[- ]free\b|\bodorless\b|^(?:no|none)$/, 'unscented'],
  [/\bmediterranean lavender\b/, 'mediterranean lavender'],
  [/\blavender (?:&|and) sweet vanilla\b/, 'lavender and sweet vanilla'],
  [/\bfresh clean\b/, 'fresh clean'],
  [/\bmountain air\b/, 'mountain air'],
  [/\bgain\b/, 'gain original'],
  [/\bpine[- ]?sol\b/, 'pine-sol'],
  [/\bfabuloso\b/, 'fabuloso'],
  [/\bclean burst\b/, 'clean burst'],
  [/\bcitrus\b/, 'citrus'],
  [/\blemon\b/, 'lemon'],
  [/\bhawaiian\b/, 'hawaiian'],
  [/\bvanilla flower\b/, 'vanilla flower'],
  [/\blavender\b/, 'lavender'],
  [/\bvanilla\b/, 'vanilla'],
  [/\bclorox\b/, 'clorox'],
  [/\bfebreze\b/, 'febreze'],
  [/\bfresh scent\b/, 'fresh'],
  [/\bscented\b/, 'scented'],
]

/** Hefty's Blackout bags are black; "translucent" is how some makers say clear. */
const COLOURS: Words = [
  [/\bblack(?:out)?\b/, 'black'],
  [/\bwhite\b/, 'white'],
  [/\bclear\b|\btranslucent\b|\btransparent\b/, 'clear'],
  [/\bblue\b/, 'blue'],
  [/\bbrown\b/, 'brown'],
  [/\bgreen\b/, 'green'],
  [/\bgr[ae]y\b/, 'grey'],
  [/\byellow\b/, 'yellow'],
]

const MATERIALS: Words = [
  [/\b(?:paper|kraft)\b/, 'paper'],
  [/\b(?:compostable|biodegradable)\b/, 'compostable'],
  [/\b(?:plastic|poly|polyethylene|ldpe|hdpe|lldpe)\b/, 'plastic'],
]

const firstWord = (words: Words, text: string): string | null => {
  const canonical = canonicalizeText(text)
  return words.find(([pattern]) => pattern.test(canonical))?.[1] ?? null
}

export const findScent = (text: string): string | null => firstWord(SCENTS, text)
export const findColour = (text: string): string | null => firstWord(COLOURS, text)
export const findMaterial = (text: string): string | null => firstWord(MATERIALS, text)

const MILS = String.raw`(\d{1,2}(?:\.\d{1,2})?|\.\d{1,2})`
const THICKNESS_IN_TEXT = new RegExp(String.raw`(?<![a-z0-9.])${MILS}\s*-?\s*mils?\b`)
/** A specification row is in mils by its name, so a bare number is a thickness there. */
const THICKNESS_VALUE = new RegExp(`^${MILS}(?:\\s*mils?)?$`)

/** A thickness in mils, as a plain number ("0.9", "3"); zero is none. */
export function findThicknessMil(text: string): string | null {
  const canonical = canonicalizeText(text)
  const digits = (THICKNESS_VALUE.exec(canonical) ?? THICKNESS_IN_TEXT.exec(canonical))?.[1]
  const mils = digits === undefined ? 0 : Number(digits)
  return mils > 0 ? String(mils) : null
}

/** Only the facts found, so a record never holds an empty detail. */
export const detailsOf = (found: Readonly<Record<DetailKey, string | null>>): Details =>
  Object.fromEntries(Object.entries(found).filter(([, value]) => value !== null)) as Details

export function detailsOfTitle(title: string): Details {
  return detailsOf({ scent: findScent(title), thickness_mil: findThicknessMil(title), colour: findColour(title), material: findMaterial(title) })
}
