import { canonicalizeText } from '../text/text'
import { KNOWN_SIZES, type KnownSize } from './types'

/**
 * Reads battery sizes out of free text (design doc 6.2). Rules run in a fixed
 * order, longest name first, and each match is removed before the next rule
 * runs, so AAAA is never also read as AAA and CR2032 never as CR2.
 *
 * A single letter (C, D, N) counts only when a battery word follows it, and a
 * bare number (2032, 357, 123) only where the title says what it is. A match
 * must stand alone: a letter inside a model number, after a hyphen or naming a
 * connector (USB-C, USB C, Type C, 6AA, S-D22) is not a size.
 */

export type SizesFound = Readonly<{
  /** Distinct sizes from the vocabulary, in the order the rules found them. */
  sizes: readonly KnownSize[]
  /** The text names a size that is not in the vocabulary (2/3 AAA, CR2477). */
  hasOther: boolean
}>

type SizeRule = Readonly<{
  pattern: RegExp
  /** A fixed size, or a function of the match for patterns that cover several. */
  size: KnownSize | 'other' | ((match: RegExpMatchArray) => KnownSize | 'other')
  /** The rule applies only to text that also matches this. */
  context?: RegExp
}>

const START = String.raw`(?<![a-z0-9.-])`
const END = String.raw`(?![a-z0-9])`
/** Where a multiple-A size may start: standing alone, or straight after a count ("4xAA"). */
const A_START = String.raw`(?:${START}|(?<=\d\s?x))`
/** A plural: "AAs", "AA's". */
const PLURAL = String.raw`(?:'?s)?`
/** A single letter that is a size: not part of a word or model number, and not a connector ("USB C", "Type C"). */
const LETTER_START = String.raw`(?<![a-z0-9.'-])(?<!\busb\s)(?<!\btype\s)`
/** Hearing-aid sizes, which are outside the vocabulary. */
const HEARING_AID_NUMBERS = '10|13|312|675'
/**
 * What must follow a single-letter size for it to be one. A maker's name ("C
 * ACDelco Alkaline Batteries") or the cell's voltage ("N 1.5V Alkaline") may
 * stand between the two.
 */
const BATTERY_WORD = String.raw`(?:[- ]cells?${END}|\s+(?:acdelco\s+)?(?:1\.5\s?v(?:olts?)?\s+)?(?:size\s+)?(?:alkaline|lithium|rechargeable|ni-?mh|batter(?:y|ies))${END})`
const COIN_NUMBERS = '2032|2025|2016|2450|1632|1620|1616|1220|1216'
/** Energizer's numbers for its silver oxide watch cells, and their IEC names. */
const WATCH_CELLS: Readonly<Record<string, KnownSize>> = { '364': 'SR621', '377': 'SR626', '379': 'SR521', '389': 'SR1130', '392': 'SR41' }
const WATCH_NUMBERS = Object.keys(WATCH_CELLS).join('|')

const rule = (source: string, size: SizeRule['size'], context?: RegExp): SizeRule => ({
  pattern: new RegExp(source, 'g'),
  size,
  ...(context === undefined ? {} : { context }),
})

const isKnownSize = (value: string): value is KnownSize => (KNOWN_SIZES as readonly string[]).includes(value)
const coinSize = (digits: string): KnownSize | 'other' => {
  const name = `CR${digits}`
  return isKnownSize(name) ? name : 'other'
}
const letterSize = (letter: string): KnownSize => (letter === 'c' ? 'C' : letter === 'd' ? 'D' : 'N')
const watchCell = (digits: string): KnownSize | 'other' => WATCH_CELLS[digits] ?? 'other'
const iecWatchCell = (digits: string): KnownSize | 'other' => {
  const name = `SR${digits}`
  return isKnownSize(name) ? name : 'other'
}

const SIZE_RULES: readonly SizeRule[] = [
  // Fractional sizes (2/3 AAA, 1/2 AA) are their own sizes, outside the vocabulary.
  rule(String.raw`${START}\d/\d\s*a{1,4}${END}`, 'other'),
  rule(String.raw`${START}cr123a?${END}`, 'CR123A'),
  // Duracell's name for the same cell.
  rule(String.raw`${START}dl123a?${END}`, 'CR123A'),
  rule(String.raw`${START}cr(\d{4})${END}`, (match) => coinSize(match[1] ?? '')),
  rule(String.raw`${START}(${COIN_NUMBERS})(?![a-z0-9.]|\s*mah)`, (match) => coinSize(match[1] ?? ''), /coin|lithium/),
  rule(String.raw`${START}123a?(?=\s+lithium${END})`, 'CR123A'),
  rule(String.raw`${START}cr2${END}`, 'CR2'),
  rule(String.raw`${START}(?:lr44|a76|ag13)${END}`, 'LR44'),
  rule(String.raw`${START}sr44w?${END}`, 'SR44'),
  rule(String.raw`(?<![a-z0-9.-])(?:357|303)(?![a-z0-9.-])`, 'SR44', /silver oxide|button/),
  rule(String.raw`${START}sr(621|626|521|1130|41)(?:sw|w)?${END}`, (match) => iecWatchCell(match[1] ?? '')),
  rule(String.raw`(?<![a-z0-9.-])(${WATCH_NUMBERS})(?![a-z0-9.-])`, (match) => watchCell(match[1] ?? ''), /silver oxide|button|watch/),
  // MN21 is Duracell's 23A, sold as "MN 21/23" too. A bare 21/23 counts only standing alone, not in 11/21/23.
  rule(String.raw`${START}(?:a23|23a|mn\s?21(?:/23)?|(?<!/)21/23(?!/))${END}`, '23A'),
  rule(String.raw`${START}9[- ]?v(?:olts?)?${END}`, '9V'),
  rule(String.raw`${START}(?:size\s+)?(?:${HEARING_AID_NUMBERS})${END}`, 'other', /hearing aid|zinc[- ]air/),
  rule(String.raw`${START}double[- ]a${PLURAL}${END}`, 'AA'),
  rule(String.raw`${START}triple[- ]a${PLURAL}${END}`, 'AAA'),
  rule(String.raw`${A_START}aaaa${PLURAL}${END}`, 'AAAA'),
  rule(String.raw`${A_START}aaa${PLURAL}${END}`, 'AAA'),
  rule(String.raw`${A_START}aa${PLURAL}${END}`, 'AA'),
  // "C and D Alkaline Batteries": the first letter borrows the second one's battery word.
  rule(String.raw`${LETTER_START}([cdn])(?=\s+(?:and|&)\s+[cdn]${BATTERY_WORD})`, (match) => letterSize(match[1] ?? '')),
  rule(String.raw`${LETTER_START}([cdn])(?=${BATTERY_WORD})`, (match) => letterSize(match[1] ?? '')),
]

type Scan = Readonly<{ text: string; found: readonly (KnownSize | 'other')[] }>

function applyRule(scan: Scan, sizeRule: SizeRule): Scan {
  if (sizeRule.context !== undefined && !sizeRule.context.test(scan.text)) return scan
  const matches = [...scan.text.matchAll(sizeRule.pattern)]
  if (matches.length === 0) return scan
  const sizes = matches.map((match) => (typeof sizeRule.size === 'function' ? sizeRule.size(match) : sizeRule.size))
  // Blank out what was read so a shorter rule cannot read it again.
  return { text: scan.text.replace(sizeRule.pattern, (matched) => ' '.repeat(matched.length)), found: [...scan.found, ...sizes] }
}

export function findSizes(text: string): SizesFound {
  const scan = SIZE_RULES.reduce(applyRule, { text: canonicalizeText(text), found: [] })
  const sizes = [...new Set(scan.found.filter((size): size is KnownSize => size !== 'other'))]
  return { sizes, hasOther: scan.found.includes('other') }
}

/** Names a specification table may use for a size that a title would need context for. */
const SPEC_ALIASES: Readonly<Record<string, KnownSize>> = {
  '9-volt': '9V',
  'double-a': 'AA',
  'triple-a': 'AAA',
  '9 volt': '9V',
  '123': 'CR123A',
  '123a': 'CR123A',
  '357': 'SR44',
  '303': 'SR44',
  c: 'C',
  d: 'D',
  n: 'N',
}

const SPEC_SEPARATOR = /[,;/&]|\band\b/
/** Words a size row may add around the size itself: "Size C", "D Cell", "AA Batteries". */
const SPEC_FILLER = /\b(?:size|cells?|batter(?:y|ies))\b/g
const HAS_DIGIT = /\d/

/**
 * Reads the value of a specification table's size row. The row is about size
 * and nothing else, so a bare letter or number is accepted and a list
 * ("AA,AAA") gives every size in it. A part that cannot be read is a size
 * outside the vocabulary only when it is a designation with a number in it
 * ("6V Lantern", "18650"); words alone ("Specialty", "Other") state nothing,
 * and the next source is asked.
 */
export function sizesFromSpecValue(value: string): SizesFound {
  const whole = canonicalizeText(value)
  if (findSizes(whole).hasOther) return { sizes: [], hasOther: true }
  const parts = whole
    .split(SPEC_SEPARATOR)
    .map((part) => part.trim())
    .filter((part) => part !== '')
  const read = parts.map((part): readonly KnownSize[] => {
    const bare = part.replace(SPEC_FILLER, ' ').replace(/\s+/g, ' ').trim()
    const alias = SPEC_ALIASES[part] ?? SPEC_ALIASES[bare]
    return alias === undefined ? findSizes(part).sizes : [alias]
  })
  const hasOther = parts.some((part, index) => read[index]?.length === 0 && HAS_DIGIT.test(part))
  return { sizes: [...new Set(read.flat())], hasOther }
}
