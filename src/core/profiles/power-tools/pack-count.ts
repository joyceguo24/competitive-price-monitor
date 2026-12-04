/**
 * How many units a listing sells, as its title counts them: "(2-Pack)",
 * "2 Pk", "Pack of 3", "Dual Pack". A battery listing may count its packs
 * as pieces ("2 Pc"); a tool kit's pieces are its accessories, so for a tool
 * only packs count. A number with no pack word next to it (a voltage, a
 * capacity, a model number) is never read as a count.
 */

/** A count stands alone: the 5 of "XC5 Pack" is a capacity. */
const BEFORE = String.raw`(?<![a-z0-9.])`
const TOOL_COUNTS: readonly RegExp[] = [
  new RegExp(String.raw`${BEFORE}(\d{1,2}) ?(?:pack|pk)s?\b`, 'g'),
  /\bpack of (\d{1,2})\b/g,
]
const BATTERY_COUNTS: readonly RegExp[] = [...TOOL_COUNTS, new RegExp(String.raw`${BEFORE}(\d{1,2}) ?(?:pc|pcs|count|ct)\b`, 'g')]
const TWO_PACK = /\b(?:dual|twin|two) pack\b/

/** The distinct counts a title gives, ascending. Several mean the title disagrees with itself. */
export function packCountsFromWords(words: string, isBattery: boolean): readonly number[] {
  const counts = (isBattery ? BATTERY_COUNTS : TOOL_COUNTS).flatMap((pattern) => [...words.matchAll(pattern)].map((match) => Number(match[1])))
  const all = TWO_PACK.test(words) ? [...counts, 2] : counts
  return [...new Set(all.filter((count) => count > 0))].toSorted((left, right) => left - right)
}
