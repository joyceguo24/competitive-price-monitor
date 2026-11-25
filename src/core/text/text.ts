/**
 * Text canonicalization shared by the normalizer and the matcher, so the same
 * title or model number always compares equal however a retailer typed it.
 */

const COMBINING_MARKS = /\p{M}/gu
const SYMBOLS_TO_DROP = /[\u00ae\u2122\u00a9\u2120]/g
const INVISIBLE = /[\u200b-\u200d\u2060\ufeff]/g
const DASHES = /[\u2010-\u2015\u2212]/g
const SINGLE_QUOTES = /[\u2018\u2019\u201a\u201b\u2032]/g
const DOUBLE_QUOTES = /[\u201c\u201d\u201e\u201f\u2033]/g
const WHITESPACE_RUN = /\s+/g
const NON_ALPHANUMERIC = /[^A-Z0-9]/g
const PASSES: readonly number[] = [1, 2, 3]
const THOUSANDS_SEPARATOR = /(?<=\d),(?=\d{3}(?!\d))/g
const TOKEN = /[a-z0-9]+(?:\.[0-9]+[a-z0-9]*)?/g

function canonicalizeOnce(input: string): string {
  return input
    .replace(SYMBOLS_TO_DROP, '')
    .normalize('NFKC')
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .normalize('NFC')
    .replace(INVISIBLE, '')
    .replace(DASHES, '-')
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .toLowerCase()
    .replace(WHITESPACE_RUN, ' ')
    .trim()
}

/** Lowercase, accent-free, single-spaced text with typographic variants folded to ASCII. */
export function canonicalizeText(input: string): string {
  // Lowercasing can expose a new compatibility form (for example a dotted
  // capital I leaves a combining dot behind), so one pass is not always a
  // fixed point. A fixed number of passes keeps the function idempotent.
  return PASSES.reduce((text) => canonicalizeOnce(text), input)
}

/** Uppercase letters and digits only: "E91BP-24" and "e91bp 24" both become "E91BP24". */
export function normalizeModelNumber(input: string): string {
  return canonicalizeText(input).toUpperCase().replace(NON_ALPHANUMERIC, '')
}

/** Canonical word tokens; "1.5v" and "3,000" each stay in one token. */
export function tokenize(input: string): readonly string[] {
  return canonicalizeText(input).replace(THOUSANDS_SEPARATOR, '').match(TOKEN) ?? []
}
