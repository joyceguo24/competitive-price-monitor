import { canonicalizeText } from '../text/text'

/**
 * Reads the number of cells in a sellable unit out of a title (design doc
 * 6.2). A number counts only next to a pack word or a size, so a voltage, a
 * capacity or a model number (9V, 2500mAh, CR2032, E91BP-24) is never read as
 * a count.
 *
 * Signals come at two levels. A total says how many cells there are
 * ("72 Count", "24 per Pack", "40-Batteries Total", "24 AA Batteries",
 * "2 packs of 12", "2 x 12 Pack"). A pack says how many are in one pack
 * ("36-Pack", "Pack of 24", "4/Pack", "Value Pack 48", "5 Tear Strip"). A
 * total wins over a pack when the two fit together: "(36-Pack) … 2-Pack,
 * 72-Count" is 72 cells. Signals that do not fit together ("24 Count (Pack of
 * 2)", "12 Pack plus 4 bonus") are reported as ambiguous, never resolved by a
 * guess.
 */

export type PackCountFound =
  | Readonly<{ kind: 'none' }>
  | Readonly<{ kind: 'count'; value: number }>
  /** Signals disagree. The values are distinct and ascending. */
  | Readonly<{ kind: 'ambiguous'; values: readonly number[] }>

/** A number that stands alone: not part of a word, a decimal, or a model number such as 7151-60PK. */
const NUMBER = String.raw`(?<![a-z0-9.]|[a-z0-9]-)(\d{1,4})`
const AFTER_NUMBER = String.raw`(?![a-z0-9.])`
const END = String.raw`(?![a-z0-9])`
const PACK_WORD = String.raw`(?:packs?|pk)`
const NAMED_PACK = String.raw`(?:value|bulk|family|mega|jumbo|club|economy)`
const COUNT_ENDS_HERE = String.raw`(?=\s*(?:$|[),;]|-?\s*(?:count|ct|batteries|cells|pieces|pcs)(?![a-z0-9])))`
const SIZE_WORD = String.raw`(?:aaaa|aaa|aa|c|d|9v|9-volt)(?:'?s)?`

const pattern = (source: string): RegExp => new RegExp(source, 'g')

/**
 * "HNN9044-3 Pack", "Cleaner-2 Pack": a count written after a hyphen, with its
 * pack word as a separate word. "7151-60PK" is one token, a model number.
 */
const HYPHEN_BEFORE_COUNT = /(?<=[a-z0-9])-(?=\d{1,4}\s+(?:packs?|count)(?![a-z0-9]))/g

/** Two numbers that multiply: "2 packs of 12", "2 x 12 Pack", "(2 Pack) x 6". */
const MULTIPLIED: readonly RegExp[] = [
  pattern(String.raw`${NUMBER}\s*-?\s*packs?\s+of\s+(\d{1,4})${AFTER_NUMBER}`),
  pattern(String.raw`${NUMBER}\s*x\s*(\d{1,4})\s*-?\s*(?:${PACK_WORD}|count|ct)${END}`),
  pattern(String.raw`${NUMBER}\s*-?\s*${PACK_WORD}\s*\)?\s*x\s*(\d{1,4})${AFTER_NUMBER}`),
]

/** "24 count each": the size of one pack, to be multiplied by the number of packs. */
const EACH = pattern(String.raw`${NUMBER}\s*-?\s*(?:count|ct|batteries|cells)\s+each${END}`)
/** "plus 4 bonus", "4 free": cells on top of the stated count. The total is then not stated anywhere. */
const EXTRA = pattern(String.raw`${NUMBER}\s+(?:bonus|free|extra)${END}`)

const TOTAL_PATTERNS: readonly RegExp[] = [
  pattern(String.raw`${NUMBER}\s*-?\s*(?:count|ct)${END}`),
  pattern(String.raw`${NUMBER}\s*-?\s*batteries\s+total${END}`),
  pattern(String.raw`${NUMBER}\s+per\s+pack${END}`),
  pattern(String.raw`${NUMBER}\s+of\s+${SIZE_WORD}${END}`),
  // "24 AA Batteries", "4 x AA Alkaline Batteries", "4xAA"
  pattern(String.raw`${NUMBER}(?:\s*x\s*|\s+)${SIZE_WORD}\s+(?:[a-z-]+\s+){0,2}?batter(?:y|ies)${END}`),
  pattern(String.raw`${NUMBER}\s*x\s*${SIZE_WORD}${END}`),
]

const PACK_PATTERNS: readonly RegExp[] = [
  pattern(String.raw`${NUMBER}\s*-?\s*${PACK_WORD}${END}`),
  pattern(String.raw`${NUMBER}\s*/\s*(?:${PACK_WORD}|box|card)${END}`),
  pattern(String.raw`(?<![a-z0-9])(?:pack|set)\s+of\s+(\d{1,4})${AFTER_NUMBER}`),
  // "Value Pack 48": a named pack with its count after it. The number must end the title or the bracket, or be
  // followed by a count word: "Value Pack 9-Volt", "Value Pack 2032 Lithium" and "Value Pack 2000 Lumens" name no count.
  pattern(String.raw`(?<![a-z0-9])${NAMED_PACK}\s+pack\s+(\d{1,3})${COUNT_ENDS_HERE}`),
  // "5 Tear Strip", "5-Tear Strip", "Tear Strip of 5": coin cells sold as a strip.
  pattern(String.raw`${NUMBER}[\s-]tear\s+strip${END}`),
  pattern(String.raw`(?<![a-z0-9])tear\s+strip\s+of\s+(\d{1,4})${AFTER_NUMBER}`),
]

const distinctAscending = (values: readonly number[]): readonly number[] =>
  [...new Set(values.filter((value) => value > 0))].sort((left, right) => left - right)

const firstGroups = (text: string, patterns: readonly RegExp[]): readonly number[] =>
  patterns.flatMap((each) => [...text.matchAll(each)].map((match) => Number(match[1])))

const product = (values: readonly number[]): number => values.reduce((total, value) => total * value, 1)
const blank = (text: string, patterns: readonly RegExp[]): string => patterns.reduce((rest, each) => rest.replace(each, ' '), text)

type Signals = Readonly<{ totals: readonly number[]; packs: readonly number[]; each: readonly number[]; extras: readonly number[] }>

function readSignals(title: string): Signals {
  const text = canonicalizeText(title).replace(HYPHEN_BEFORE_COUNT, ' ')
  const multiplied = MULTIPLIED.flatMap((each) => [...text.matchAll(each)].map((match) => Number(match[1]) * Number(match[2])))
  // What was read as one signal is removed, so "packs of 12" is not read again as a pack of 12.
  const withoutMultiplied = blank(text, MULTIPLIED)
  const each = distinctAscending(firstGroups(withoutMultiplied, [EACH]))
  const rest = blank(withoutMultiplied, [EACH])
  return {
    totals: distinctAscending([...multiplied, ...firstGroups(rest, TOTAL_PATTERNS)]),
    packs: distinctAscending(firstGroups(rest, PACK_PATTERNS)),
    each,
    extras: distinctAscending(firstGroups(rest, [EXTRA])),
  }
}

const count = (value: number): PackCountFound => ({ kind: 'count', value })
const ambiguous = (...groups: readonly (readonly number[])[]): PackCountFound => ({ kind: 'ambiguous', values: distinctAscending(groups.flat()) })

/** One total and some pack sizes fit together when the packs repeat the total or multiply up to it. */
function fitsTogether(total: number, packs: readonly number[]): boolean {
  const others = packs.filter((pack) => pack !== total)
  return others.length === 0 || product(packs) === total || product(others) === total
}

export function findPackCount(title: string): PackCountFound {
  const { totals, packs, each, extras } = readSignals(title)
  const stated = [...totals, ...packs, ...each]
  if (stated.length === 0 && extras.length === 0) return { kind: 'none' }
  if (extras.length > 0) return ambiguous(stated, extras)
  if (each.length > 0) {
    const [perPack, packCount] = [each[0], packs[0]]
    const isOnePair = each.length === 1 && packs.length === 1 && totals.length === 0
    return isOnePair && perPack !== undefined && packCount !== undefined ? count(perPack * packCount) : ambiguous(stated)
  }
  const [total] = totals
  if (total !== undefined) return totals.length === 1 && fitsTogether(total, packs) ? count(total) : ambiguous(totals, packs)
  const [pack] = packs
  return pack !== undefined && packs.length === 1 ? count(pack) : ambiguous(packs)
}
