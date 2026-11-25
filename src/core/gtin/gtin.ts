/**
 * GTIN (UPC-A, EAN-13, GTIN-14) validation and normalization.
 * Barcodes are text everywhere: leading zeros are significant.
 */

// 8-digit codes are refused: an EAN-8 and a compressed UPC-E look the same
// but expand to different GTINs, and guessing would create false exact matches.
const GTIN_LENGTHS: readonly number[] = [12, 13, 14]
const GTIN14_LENGTH = 14
const SEPARATORS = /[\s-]/g
const DIGITS_ONLY = /^\d+$/
const ODD_WEIGHT = 3
const EVEN_WEIGHT = 1

export type GtinRejection = 'empty' | 'non_digit' | 'bad_length' | 'bad_check_digit' | 'all_zeros'

export type GtinResult =
  | { readonly ok: true; readonly gtin14: string }
  | { readonly ok: false; readonly reason: GtinRejection }

/** Check digit for a GTIN body (every digit except the last). */
export function computeGtinCheckDigit(body: string): number {
  if (!DIGITS_ONLY.test(body)) {
    throw new Error('GTIN body must contain digits only')
  }
  const sum = [...body]
    .reverse()
    .reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? ODD_WEIGHT : EVEN_WEIGHT), 0)
  return (10 - (sum % 10)) % 10
}

export function normalizeGtin(input: string): GtinResult {
  const digits = input.replace(SEPARATORS, '')
  if (digits.length === 0) return { ok: false, reason: 'empty' }
  if (!DIGITS_ONLY.test(digits)) return { ok: false, reason: 'non_digit' }
  if (!GTIN_LENGTHS.includes(digits.length)) return { ok: false, reason: 'bad_length' }
  if (/^0+$/.test(digits)) return { ok: false, reason: 'all_zeros' }
  const expected = computeGtinCheckDigit(digits.slice(0, -1))
  if (expected !== Number(digits.at(-1))) return { ok: false, reason: 'bad_check_digit' }
  return { ok: true, gtin14: digits.padStart(GTIN14_LENGTH, '0') }
}

export function isValidGtin(input: string): boolean {
  return normalizeGtin(input).ok
}
