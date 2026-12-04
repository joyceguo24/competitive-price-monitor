import { canonicalizeText } from '@/core/text/text'
import { distinct } from './lists'
import { MULTIPLE, OTHER, USUAL_BASE, composeSize, type Base, type ShapeFamily } from './vocabulary'

/**
 * Reads a bulb's shape and base out of a title or a specification value. Bases
 * are read first and blanked out, so a pin base (G9) is never also read as a
 * globe; then shape codes (A19, BR30, PAR30L), GE's candle codes (CAC is a bent
 * tip on a candelabra base) and the tip words of candle bulbs.
 *
 * A title that names a shape but no base gets the shape's usual base (an A19 is
 * an E26 bulb), marked as inferred so the record says the base was not stated.
 * A stated base always wins: an A19 on a GU24 bi-pin base is not an E26 bulb.
 */

export type ShapeFound = Readonly<{
  /** A size of the vocabulary, `other`, `multiple`, or null when the text says nothing that settles it. */
  value: string | null
  /** True when the base was not stated and the shape's usual base was taken. */
  baseInferred: boolean
  /** The shape code as written ("B11", "PAR30L"), kept as a detail. */
  code: string | null
}>

/** A pattern and what a match of it says; nothing (null or undefined) for a match that turns out to name nothing. */
type Rule<T> = Readonly<{ pattern: RegExp; read: (match: RegExpMatchArray, text: string) => T | null | undefined }>
type Scan<T> = Readonly<{ text: string; found: readonly T[] }>

const START = String.raw`(?<![a-z0-9.])`
const END = String.raw`(?![a-z0-9])`

const rule = <T>(source: string, read: Rule<T>['read']): Rule<T> => ({ pattern: new RegExp(source, 'g'), read })
const fixed = (base: Base): Rule<Base>['read'] => () => base

/** In reading order: a mini candelabra base is not a candelabra base. */
const BASE_RULES: readonly Rule<Base>[] = [
  rule(
    String.raw`mini[- ]?can(?:delabra)?${END}|${START}e-?(?:11|14|27|39)${END}|\bmogul\b|${START}gu-?24${END}|${START}gu-?4${END}|${START}gy-?6\.35${END}|${START}g-?[489]${END}|${START}ba-?15[ds]?${END}|\bbayonet\b|\bwedge\b|${START}r7s${END}|double[- ]ended`,
    fixed('outside'),
  ),
  rule(String.raw`${START}e-?26${END}|\bmedium(?:\s+screw)?\s+base\b|\bmed\.?\s+base\b|\bstandard\s+base\b`, fixed('e26')),
  rule(String.raw`${START}e-?12${END}|\bcandelabra\b|\bcand\.?\s+base\b`, fixed('e12')),
  rule(String.raw`${START}e-?17${END}|\bintermediate\b`, fixed('e17')),
  rule(String.raw`${START}gu-?10${END}`, fixed('gu10')),
  rule(String.raw`${START}g[ux]-?5\.3${END}`, fixed('gu5_3')),
  rule(String.raw`\bbi-?\s?pin\b`, fixed('bi_pin')),
]

type ShapeHit = Readonly<{ family: ShapeFamily | 'other'; base: Base | null; code: string | null }>

/** The shapes each letter code names, by the number after it. A code the table lacks (PS35, R16, C7) is a shape outside the vocabulary. */
const CODED: Readonly<Record<string, Readonly<Record<string, ShapeFamily>>>> = {
  a: { '15': 'a15', '19': 'a19', '21': 'a21', '23': 'a23' },
  ps: { '25': 'ps25' },
  br: { '20': 'br20', '30': 'br30', '40': 'br40' },
  r: { '14': 'r14', '20': 'r20', '30': 'r30', '40': 'r40' },
  par: { '16': 'par16', '20': 'par20', '30': 'par30', '38': 'par38' },
  mr: { '16': 'mr16' },
  b: { '8': 'b', '10': 'b', '11': 'b', '13': 'b' },
  ca: { '8': 'ca', '9': 'ca', '10': 'ca', '11': 'ca' },
  f: { '10': 'f', '15': 'f', '20': 'f' },
  g: { '16': 'g16_5', '16.5': 'g16_5', '25': 'g25', '30': 'g30', '40': 'g40' },
  st: { '19': 'st19' },
  c: {},
}
/** Letters whose codes always have two digits: "A1" or "R7" is not a bulb shape. */
const TWO_DIGIT_LETTERS: ReadonlySet<string> = new Set(['a', 'ps', 'br', 'r', 'par', 'mr', 'f', 'g', 'st'])

/** GE names its candle bulbs by tip and base: blunt (B) or bent (CA), candelabra (C) or medium (M). */
const GE_CODES: Readonly<Record<string, ShapeHit>> = {
  bc: { family: 'b', base: 'e12', code: 'BC' },
  bm: { family: 'b', base: 'e26', code: 'BM' },
  cac: { family: 'ca', base: 'e12', code: 'CAC' },
  cam: { family: 'ca', base: 'e26', code: 'CAM' },
}

function par30Neck(suffix: string, text: string): 'par30l' | 'par30s' | 'par30' {
  if (suffix.startsWith('l') || /\blong[- ]neck\b/.test(text)) return 'par30l'
  return suffix.startsWith('s') || /\bshort[- ]neck\b/.test(text) ? 'par30s' : 'par30'
}

function codedShape(match: RegExpMatchArray, text: string): ShapeHit | null {
  const [letters, digits, suffix] = [match[1] ?? '', match[2] ?? '', match[3] ?? '']
  if (TWO_DIGIT_LETTERS.has(letters) && digits.length < 2) return null
  const named = CODED[letters]?.[digits]
  const isPar30 = named === 'par30'
  if (named === undefined || (suffix !== '' && !isPar30)) return { family: 'other', base: null, code: `${letters}${digits}${suffix}`.toUpperCase() }
  const family = isPar30 ? par30Neck(suffix, text) : named
  const neck = family === 'par30l' ? 'l' : family === 'par30s' ? 's' : ''
  return { family, base: null, code: `${letters}${digits}${neck}`.toUpperCase() }
}

const SHAPE_RULES: readonly Rule<ShapeHit>[] = [
  rule(String.raw`${START}(?:bc|bm|cac|cam)${END}`, (match) => GE_CODES[match[0]]),
  rule(String.raw`${START}(par|br|mr|ps|st|ca|a|b|c|f|g|r)-?(\d{1,2}(?:\.5)?)(ln|sn|l|s)?${END}`, codedShape),
  // Tubular, indicator and night-light shapes (T4, T7N, S11): none is in the vocabulary.
  rule(String.raw`${START}([ts])-?(\d{1,2})([a-z]{0,2})${END}`, (match) => ({ family: 'other', base: null, code: match[0].replace('-', '').toUpperCase() })),
  rule(String.raw`\bblunt[- ]tip\b`, () => ({ family: 'b', base: null, code: null })),
  rule(String.raw`\bbent[- ]tip\b`, () => ({ family: 'ca', base: null, code: null })),
  rule(String.raw`\bflame[- ]tip\b`, () => ({ family: 'f', base: null, code: null })),
]

function readAll<T>(text: string, rules: readonly Rule<T>[]): Scan<T> {
  return rules.reduce<Scan<T>>(
    (scan, each) => ({
      text: scan.text.replace(each.pattern, (matched) => ' '.repeat(matched.length)),
      found: [...scan.found, ...[...scan.text.matchAll(each.pattern)].map((match) => each.read(match, text)).filter((hit): hit is T => hit !== null && hit !== undefined)],
    }),
    { text, found: [] },
  )
}

type Sized = Pick<ShapeFound, 'value' | 'baseInferred'>
const said = (value: string | null): Sized => ({ value, baseInferred: false })

function sizeWithoutShape(bases: readonly Base[]): Sized {
  const [base] = bases
  if (bases.length !== 1 || base === undefined) return said(null)
  if (base === 'gu10') return said(composeSize(null, base))
  return said(base === 'outside' || base === 'bi_pin' ? OTHER : null)
}

function sizeOf(families: readonly (ShapeFamily | 'other')[], bases: readonly Base[]): Sized {
  const [family] = families
  if (families.length > 1) return said(MULTIPLE)
  if (family === undefined) return sizeWithoutShape(bases)
  const [base] = bases
  if (family === 'other' || (bases.length === 1 && base === 'outside')) return said(OTHER)
  if (bases.length > 1) return said(null)
  if (base !== undefined) return said(composeSize(family, base) ?? OTHER)
  const usual = USUAL_BASE[family]
  return usual === undefined ? said(null) : { value: composeSize(family, usual), baseInferred: true }
}

export function findShape(text: string): ShapeFound {
  const bases = readAll(canonicalizeText(text), BASE_RULES)
  const shapes = readAll(bases.text, SHAPE_RULES).found
  const allBases = distinct([...bases.found, ...shapes.map((hit) => hit.base).filter((base): base is Base => base !== null)])
  const sized = sizeOf(
    distinct(shapes.map((hit) => hit.family)),
    allBases,
  )
  return { ...sized, code: shapes.find((hit) => hit.code !== null)?.code ?? null }
}
