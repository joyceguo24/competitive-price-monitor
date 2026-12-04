import { canonicalizeText } from '@/core/text/text'

/**
 * A title read as words. Retailers write one name many ways ("Drill/Driver",
 * "Drill-Driver", and a Fleet Farm address's "drill-driver"), so the readers
 * of this profile match words, not punctuation. Decimal points stay, since
 * "5.0Ah" and "XC5.0" carry a capacity.
 */

/** A dot that is not a decimal point: "in." and "Pk." lose theirs, "5.0Ah" keeps its. */
const NON_DECIMAL_DOT = /(?<!\d)\.|\.(?!\d)/g
const BETWEEN_WORDS = /[^a-z0-9.]+/g

export function wordsOf(text: string): string {
  return canonicalizeText(text)
    .replace(/\+/g, ' plus ')
    .replace(/&/g, ' and ')
    .replace(NON_DECIMAL_DOT, ' ')
    .replace(BETWEEN_WORDS, ' ')
    .trim()
}

/** Where a title starts naming what comes with the product: "w/ Battery", "with Bag", "+ Charger". */
const EXTRAS_START = /\s(?:w|with|includes?|including|plus|featuring)\s/
/** "Case Included": an extra named after the product. */
const NAMED_AS_INCLUDED = /\b[a-z0-9.]+ included\b/g

/** Where the extras start in a title's words, or -1 when it names none. */
export const extrasStartOf = (words: string): number => words.search(EXTRAS_START)

/**
 * The words that name the product itself, without the extras that come with
 * it. Scope is read here: "Drill Kit w/ Bit Set" is a drill, "Impact Driver
 * Bit Set" is bits.
 */
export function headOf(words: string): string {
  const [head = ''] = words.split(EXTRAS_START)
  return head.replace(NAMED_AS_INCLUDED, ' ').replace(/\s+/g, ' ').trim()
}

const FOR = /\sfor\s/

/** The words a tool kind is read from: a title names what a part or a battery fits after "for". */
export function kindTextOf(words: string): string {
  const [before = ''] = words.split(FOR)
  return before
}
