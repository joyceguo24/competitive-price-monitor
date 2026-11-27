/**
 * Integer-cent money arithmetic. No floating-point money is stored or passed
 * between modules: values enter through the parsers here and stay integers.
 */

declare const centsBrand: unique symbol

/** A whole number of US cents. Negative values are allowed for differences. */
export type Cents = number & { readonly [centsBrand]: true }

export type RoundingMode = 'half_away_from_zero' | 'ceil' | 'floor'

export const BPS_SCALE = 10_000
const CENTS_PER_DOLLAR = 100
const MAX_API_DOLLARS = 1_000_000
const API_CENT_TOLERANCE = 1e-6
const DECIMAL_MONEY_PATTERN = /^\$?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/

export type MoneyErrorCode = 'not_integer' | 'unparseable' | 'out_of_range' | 'bad_divisor'

export class MoneyError extends Error {
  readonly code: MoneyErrorCode

  constructor(code: MoneyErrorCode, message: string) {
    super(message)
    this.name = 'MoneyError'
    this.code = code
  }
}

function assertSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError('not_integer', `${label} must be a safe integer, got ${String(value)}`)
  }
}

export function cents(value: number): Cents {
  assertSafeInteger(value, 'Cents')
  return value as Cents
}

/** Parses hand-entered money text such as "15.87", "$1,234.50" or "15". */
export function centsFromDecimalString(input: string): Cents {
  const match = DECIMAL_MONEY_PATTERN.exec(input.trim())
  if (!match) {
    throw new MoneyError('unparseable', `Not a money amount: ${JSON.stringify(input)}`)
  }
  const dollars = Number(match[1].replaceAll(',', ''))
  const fraction = Number((match[2] ?? '').padEnd(2, '0'))
  return cents(dollars * CENTS_PER_DOLLAR + fraction)
}

/** Converts a JSON number of dollars (15.87) to cents, refusing sub-cent values. */
export function centsFromApiNumber(value: number): Cents {
  if (!Number.isFinite(value) || value < 0 || value > MAX_API_DOLLARS) {
    throw new MoneyError('out_of_range', `Price out of range: ${String(value)}`)
  }
  const scaled = value * CENTS_PER_DOLLAR
  const rounded = Math.round(scaled)
  if (Math.abs(scaled - rounded) > API_CENT_TOLERANCE) {
    throw new MoneyError('unparseable', `Price has more than two decimals: ${String(value)}`)
  }
  return cents(rounded)
}

/** Money for a file: "15.87", with no symbol and no thousands separator. `centsFromDecimalString` reads it back. */
export function decimalStringFromCents(amount: Cents): string {
  const absolute = Math.abs(amount)
  const fraction = String(absolute % CENTS_PER_DOLLAR).padStart(2, '0')
  return `${amount < 0 ? '-' : ''}${Math.floor(absolute / CENTS_PER_DOLLAR)}.${fraction}`
}

export function formatCents(amount: Cents): string {
  const absolute = Math.abs(amount)
  const dollars = Math.floor(absolute / CENTS_PER_DOLLAR).toLocaleString('en-US')
  const fraction = String(absolute % CENTS_PER_DOLLAR).padStart(2, '0')
  return `${amount < 0 ? '-' : ''}$${dollars}.${fraction}`
}

/**
 * Floor division. For safe integers the floating-point quotient can never
 * round across an integer boundary (that would need quotient x divisor above
 * 2^53), so `Math.floor` is exact here.
 */
function floorDivide(numerator: number, denominator: number): { quotient: number; remainder: number } {
  const quotient = Math.floor(numerator / denominator)
  return { quotient, remainder: numerator - quotient * denominator }
}

/** Integer division with an explicit rounding direction. The denominator must be positive. */
export function divideRounded(numerator: number, denominator: number, mode: RoundingMode): number {
  if (!Number.isSafeInteger(denominator) || denominator <= 0) {
    throw new MoneyError('bad_divisor', `Divisor must be a positive integer, got ${String(denominator)}`)
  }
  assertSafeInteger(numerator, 'Numerator')
  if (mode === 'half_away_from_zero') {
    const { quotient, remainder } = floorDivide(Math.abs(numerator), denominator)
    const magnitude = remainder * 2 >= denominator ? quotient + 1 : quotient
    return numerator < 0 ? -magnitude : magnitude
  }
  const { quotient, remainder } = floorDivide(numerator, denominator)
  return mode === 'ceil' && remainder !== 0 ? quotient + 1 : quotient
}

function multiplyExact(left: number, right: number): number {
  assertSafeInteger(left, 'Multiplicand')
  assertSafeInteger(right, 'Multiplier')
  const product = left * right
  assertSafeInteger(product, 'Product')
  return product
}

/** amount × bps ÷ 10,000. 9,500 bps of $18.99 is $18.04. */
export function applyBps(amount: Cents, bps: number, mode: RoundingMode): Cents {
  return cents(divideRounded(multiplyExact(amount, bps), BPS_SCALE, mode))
}

/** part ÷ whole in basis points. The whole must be positive. */
export function ratioBps(part: number, whole: number, mode: RoundingMode = 'half_away_from_zero'): number {
  return divideRounded(multiplyExact(part, BPS_SCALE), whole, mode)
}

/** amount × numerator ÷ denominator, for converting a price between pack sizes. */
export function scaleCents(amount: Cents, numerator: number, denominator: number, mode: RoundingMode): Cents {
  if (!Number.isSafeInteger(numerator) || numerator <= 0) {
    throw new MoneyError('bad_divisor', `Scale numerator must be a positive integer, got ${String(numerator)}`)
  }
  return cents(divideRounded(multiplyExact(amount, numerator), denominator, mode))
}
