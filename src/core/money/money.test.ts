import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  applyBps,
  cents,
  centsFromApiNumber,
  centsFromDecimalString,
  decimalStringFromCents,
  divideRounded,
  formatCents,
  MoneyError,
  ratioBps,
  scaleCents,
} from './money'

describe('cents', () => {
  it('accepts whole numbers of cents, including zero and negatives', () => {
    expect(cents(1587)).toBe(1587)
    expect(cents(0)).toBe(0)
    expect(cents(-25)).toBe(-25)
  })

  it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])('rejects %s', (value) => {
    expect(() => cents(value)).toThrow(MoneyError)
  })
})

describe('centsFromDecimalString', () => {
  it.each([
    ['15.87', 1587],
    ['$15.87', 1587],
    [' 15.87 ', 1587],
    ['15', 1500],
    ['15.8', 1580],
    ['0.05', 5],
    ['1,234.50', 123450],
    ['$1,234', 123400],
  ])('parses %s', (input, expected) => {
    expect(centsFromDecimalString(input)).toBe(expected)
  })

  it.each(['', '  ', 'abc', '-5.00', '15.877', '15.', '.5', '1,23.00', '15.87 each', '1e3', '$'])(
    'rejects %j',
    (input) => {
      expect(() => centsFromDecimalString(input)).toThrow(MoneyError)
    },
  )
})

describe('centsFromApiNumber', () => {
  it.each([
    [15.87, 1587],
    [9.48, 948],
    [0.1 + 0.2, 30],
    [74.12, 7412],
    [19, 1900],
    [0, 0],
  ])('converts %s', (input, expected) => {
    expect(centsFromApiNumber(input)).toBe(expected)
  })

  it.each([15.875, -1, Number.NaN, Number.POSITIVE_INFINITY, 1e12])('rejects %s', (input) => {
    expect(() => centsFromApiNumber(input)).toThrow(MoneyError)
  })
})

describe('formatCents', () => {
  it.each([
    [1587, '$15.87'],
    [5, '$0.05'],
    [0, '$0.00'],
    [123450, '$1,234.50'],
    [-250, '-$2.50'],
  ])('formats %s', (input, expected) => {
    expect(formatCents(cents(input))).toBe(expected)
  })
})

describe('decimalStringFromCents', () => {
  it.each([
    [1587, '15.87'],
    [5, '0.05'],
    [0, '0.00'],
    [123450, '1234.50'],
    [-250, '-2.50'],
  ])('writes %s for a file', (input, expected) => {
    expect(decimalStringFromCents(cents(input))).toBe(expected)
  })

  it('is read back by centsFromDecimalString', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100_000_000 }), (amount) => {
        expect(centsFromDecimalString(decimalStringFromCents(cents(amount)))).toBe(amount)
      }),
    )
  })
})

describe('divideRounded', () => {
  it.each([
    [7, 2, 'half_away_from_zero', 4],
    [-7, 2, 'half_away_from_zero', -4],
    [5, 3, 'half_away_from_zero', 2],
    [4, 3, 'half_away_from_zero', 1],
    [7, 2, 'ceil', 4],
    [-7, 2, 'ceil', -3],
    [7, 2, 'floor', 3],
    [-7, 2, 'floor', -4],
    [6, 3, 'ceil', 2],
    [6, 3, 'floor', 2],
    [0, 5, 'ceil', 0],
  ] as const)('%s / %s (%s) = %s', (numerator, denominator, mode, expected) => {
    expect(divideRounded(numerator, denominator, mode)).toBe(expected)
  })

  it.each([
    [1, 0],
    [1, -2],
    [1.5, 2],
    [1, 2.5],
  ])('rejects %s / %s', (numerator, denominator) => {
    expect(() => divideRounded(numerator, denominator, 'floor')).toThrow(MoneyError)
  })

  it('stays within one unit of the true quotient and respects direction', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1_000_000_000, max: 1_000_000_000 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (numerator, denominator) => {
          const floor = divideRounded(numerator, denominator, 'floor')
          const ceil = divideRounded(numerator, denominator, 'ceil')
          const nearest = divideRounded(numerator, denominator, 'half_away_from_zero')
          expect(floor * denominator).toBeLessThanOrEqual(numerator)
          expect(ceil * denominator).toBeGreaterThanOrEqual(numerator)
          expect(ceil - floor).toBe(numerator % denominator === 0 ? 0 : 1)
          expect(nearest === floor || nearest === ceil).toBe(true)
        },
      ),
    )
  })
})

describe('applyBps', () => {
  it('takes 5% off $18.99 without drifting', () => {
    expect(applyBps(cents(1899), 9500, 'half_away_from_zero')).toBe(1804)
  })

  it('rounds in the requested direction', () => {
    expect(applyBps(cents(999), 8500, 'ceil')).toBe(850)
    expect(applyBps(cents(999), 8500, 'floor')).toBe(849)
  })

  it('rejects fractional basis points', () => {
    expect(() => applyBps(cents(100), 12.5, 'floor')).toThrow(MoneyError)
  })
})

describe('ratioBps', () => {
  it('expresses a part as basis points of a whole', () => {
    expect(ratioBps(15, 100)).toBe(1500)
    expect(ratioBps(1, 3)).toBe(3333)
    expect(ratioBps(-1, 3)).toBe(-3333)
  })

  it('rejects a zero or negative whole', () => {
    expect(() => ratioBps(1, 0)).toThrow(MoneyError)
  })
})

describe('scaleCents', () => {
  it('converts a 48-pack price to a 24-pack equivalent', () => {
    expect(scaleCents(cents(4206), 24, 48, 'half_away_from_zero')).toBe(2103)
  })

  it('rounds a 36-pack price scaled to 24', () => {
    expect(scaleCents(cents(1587), 24, 36, 'half_away_from_zero')).toBe(1058)
  })

  it('rejects a non-positive pack size', () => {
    expect(() => scaleCents(cents(100), 0, 4, 'floor')).toThrow(MoneyError)
    expect(() => scaleCents(cents(100), 4, 0, 'floor')).toThrow(MoneyError)
  })
})
