import { canonicalizeText } from '@/core/text/text'

/**
 * Reads the number of bags in a sellable pack out of a title, after the
 * battery reader (`src/core/normalize/pack-count.ts`). A number counts only
 * beside a count word, so a capacity, a thickness or a dimension is never
 * read as one.
 *
 * A total says how many bags there are ("110-Count", "80 Ct", "Box of 20",
 * "50 Bags"). A pack says how many in one pack ("- 30 Pk", "(5-Pack)",
 * "Pack of 2"). A title selling several boxes ("(40-Count, 3-Pack)") does not
 * say whether 40 is the box or the whole, so such counts are reported as
 * ambiguous, with their product among the readings, never resolved by a guess.
 * Unlike a battery, a trash bag is never sold one at a time, so no count is
 * assumed when none is named.
 */

export type CountFound =
  | Readonly<{ kind: 'none' }>
  | Readonly<{ kind: 'count'; value: number }>
  /** Signals disagree. The values are distinct and ascending. */
  | Readonly<{ kind: 'ambiguous'; values: readonly number[] }>

/** A number that stands alone: not part of a word, a decimal, or a model number such as 7151-60PK. */
const NUMBER = String.raw`(?<![a-z0-9.]|[a-z0-9]-)(\d{1,4})`
const AFTER_NUMBER = String.raw`(?![a-z0-9.])`
const END = String.raw`(?![a-z0-9])`
const COUNT_WORD = String.raw`(?:count|ct|cnt)\.?`
const PACK_WORD = String.raw`(?:packs?|pks?)\.?`
const BAG_WORD = String.raw`(?:bags|liners|sacks)`
/** Words a title may put between a count and its bags: "40 Trash Bags", "50 Large Lawn Bags". */
const BAG_ADJECTIVE = String.raw`(?:trash|garbage|waste|kitchen|tall|lawn|leaf|yard|contractor|refuse|large|small|medium|can|clean-up|recycling|compactor|drawstring|heavy|duty|black|white|clear)`
const THOUSANDS_SEPARATOR = /(?<=\d),(?=\d{3}(?!\d))/g

const pattern = (source: string): RegExp => new RegExp(source, 'g')

/** Two numbers that multiply: "2 Packs of 45", "2 x 45 Count". */
const MULTIPLIED: readonly RegExp[] = [
  pattern(String.raw`${NUMBER}\s*-?\s*(?:packs?|pks?|boxes|rolls)\s+of\s+(\d{1,4})${AFTER_NUMBER}`),
  pattern(String.raw`${NUMBER}\s*x\s*(\d{1,4})\s*-?\s*(?:${COUNT_WORD}|${PACK_WORD}|${BAG_WORD})${END}`),
]

/** The size of one pack, to be multiplied by the number of packs: "45 Count Each", "25 per Roll". */
const EACH: readonly RegExp[] = [pattern(String.raw`${NUMBER}\s*-?\s*(?:${COUNT_WORD}|bags)\s+each${END}`), pattern(String.raw`${NUMBER}\s*(?:per|/)\s*roll${END}`)]

const TOTAL_PATTERNS: readonly RegExp[] = [
  pattern(String.raw`${NUMBER}\s*-?\s*${COUNT_WORD}${END}`),
  pattern(String.raw`${NUMBER}\s*-?\s*(?:${BAG_ADJECTIVE}\s+){0,3}${BAG_WORD}${END}`),
  pattern(String.raw`(?<![a-z0-9])(?:box|roll|carton)\s+of\s+(\d{1,4})${AFTER_NUMBER}`),
  pattern(String.raw`${NUMBER}\s*(?:per|/)\s*(?:box|carton|case|package)${END}`),
]

const PACK_PATTERNS: readonly RegExp[] = [pattern(String.raw`${NUMBER}\s*-?\s*${PACK_WORD}${END}`), pattern(String.raw`(?<![a-z0-9])(?:pack|case|set)\s+of\s+(\d{1,4})${AFTER_NUMBER}`)]

const distinctAscending = (values: readonly number[]): readonly number[] => [...new Set(values.filter((value) => value > 0))].sort((left, right) => left - right)
const firstGroups = (text: string, patterns: readonly RegExp[]): readonly number[] => patterns.flatMap((each) => [...text.matchAll(each)].map((match) => Number(match[1])))
const blank = (text: string, patterns: readonly RegExp[]): string => patterns.reduce((rest, each) => rest.replace(each, ' '), text)
const product = (values: readonly number[]): number => values.reduce((total, value) => total * value, 1)

type Signals = Readonly<{ totals: readonly number[]; packs: readonly number[]; each: readonly number[] }>

function readSignals(title: string): Signals {
  const text = canonicalizeText(title).replace(THOUSANDS_SEPARATOR, '')
  const multiplied = MULTIPLIED.flatMap((each) => [...text.matchAll(each)].map((match) => Number(match[1]) * Number(match[2])))
  // What was read as one signal is removed, so "Packs of 45" is not read again as a pack of 45.
  const rest = blank(blank(text, MULTIPLIED), EACH)
  return {
    totals: distinctAscending([...multiplied, ...firstGroups(rest, TOTAL_PATTERNS)]),
    packs: distinctAscending(firstGroups(rest, PACK_PATTERNS)),
    each: distinctAscending(firstGroups(blank(text, MULTIPLIED), EACH)),
  }
}

const count = (value: number): CountFound => ({ kind: 'count', value })
const ambiguous = (...groups: readonly (readonly number[])[]): CountFound => ({ kind: 'ambiguous', values: distinctAscending(groups.flat()) })

/** A total and some pack sizes fit together when the packs repeat the total or multiply up to it. */
function fitsTogether(total: number, packs: readonly number[]): boolean {
  const others = packs.filter((pack) => pack !== total)
  return others.length === 0 || product(packs) === total || product(others) === total
}

/** One total beside packs that do not fit it: the total, the packs, and, for one pack, the total times that pack. */
function totalWithPacks(total: number, packs: readonly number[]): CountFound {
  const [pack] = packs
  return packs.length === 1 && pack !== undefined ? ambiguous([total], packs, [total * pack]) : ambiguous([total], packs)
}

export function findBagCount(title: string): CountFound {
  const { totals, packs, each } = readSignals(title)
  if (totals.length + packs.length + each.length === 0) return { kind: 'none' }
  const [perPack] = each
  if (perPack !== undefined) {
    const [packCount] = packs
    const isOnePair = each.length === 1 && packs.length === 1 && totals.length === 0 && packCount !== undefined
    return isOnePair ? count(perPack * packCount) : ambiguous(totals, packs, each)
  }
  const [total] = totals
  if (total !== undefined && totals.length === 1) return fitsTogether(total, packs) ? count(total) : totalWithPacks(total, packs)
  const [pack] = packs
  return totals.length === 0 && packs.length === 1 && pack !== undefined ? count(pack) : ambiguous(totals, packs)
}

const WHOLE_NUMBER = /^(\d{1,5})(?:\.0+)?$/

/** A specification table's count: a whole number, as Home Depot writes it ("110", "110.0"). Zero is no count. */
export function countOfSpecValue(value: string): number | null {
  const digits = canonicalizeText(value).replace(THOUSANDS_SEPARATOR, '').match(WHOLE_NUMBER)?.[1]
  const found = digits === undefined ? 0 : Number(digits)
  return found > 0 ? found : null
}
