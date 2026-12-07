import { canonicalizeText } from '@/core/text/text'

/**
 * Reads the number of bulbs in a pack out of a title: "(4-Pack)", "4 Pk",
 * "4-Pak", "2ct", "2pc", "Pack of 6", "6 per Case", "Twin Pack". A number
 * counts only next to a pack word, so a wattage, a voltage, a lumen output, a
 * three-way or a panel count is never read as one. Counts that disagree are
 * reported, never settled by a guess.
 */

export type PackFound =
  | Readonly<{ kind: 'none' }>
  | Readonly<{ kind: 'count'; value: number }>
  /** The title gives different counts. The values are distinct and ascending. */
  | Readonly<{ kind: 'ambiguous'; values: readonly number[] }>

const NUMBER = String.raw`(?<![a-z0-9.])(\d{1,3})`
const END = String.raw`(?![a-z0-9])`

const COUNT_PATTERNS: readonly RegExp[] = [
  new RegExp(String.raw`${NUMBER}\s?-?\s?(?:packs?|pks?|pak|count|ct|pcs?|pieces?)${END}`, 'g'),
  new RegExp(String.raw`(?<![a-z0-9])(?:pack|set|case|box)\s+of\s+(\d{1,3})(?![a-z0-9.])`, 'g'),
  new RegExp(String.raw`${NUMBER}\s*(?:\bper\s+|/\s*)(?:pack|pk|box|case|carton)${END}`, 'g'),
]
const TWIN_PACK = /\btwin[- ]pack\b/

export function findPackCount(title: string): PackFound {
  const text = canonicalizeText(title)
  const counts = [...COUNT_PATTERNS.flatMap((each) => [...text.matchAll(each)].map((match) => Number(match[1]))), ...(TWIN_PACK.test(text) ? [2] : [])]
  const values = [...new Set(counts.filter((count) => count > 0))].sort((left, right) => left - right)
  const [only] = values
  if (only === undefined) return { kind: 'none' }
  return values.length === 1 ? { kind: 'count', value: only } : { kind: 'ambiguous', values }
}

const SEVERAL_BULBS = /\b(?:light\s?)?bulbs\b|\blamps\b|\bfloodlights\b|\bspotlights\b/

/** The title speaks of bulbs in the plural, so a pack with no count is not taken to hold one. */
export const namesSeveralBulbs = (title: string): boolean => SEVERAL_BULBS.test(canonicalizeText(title))
