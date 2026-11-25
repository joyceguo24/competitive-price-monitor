import { describe, expect, it } from 'vitest'
import { computeGtinCheckDigit, isValidGtin, normalizeGtin } from './gtin'

describe('computeGtinCheckDigit', () => {
  it.each([
    ['03980006819', 4], // Energizer MAX AA 36-pack, UPC-A body from the Home Depot product response
    ['400638133393', 1], // EAN-13 body
    ['7351353', 7], // EAN-8 body
    ['1001234567890', 2], // GTIN-14 body
  ])('body %s has check digit %s', (body, expected) => {
    expect(computeGtinCheckDigit(body)).toBe(expected)
  })

  it('rejects a body that is not all digits', () => {
    expect(() => computeGtinCheckDigit('12a4')).toThrow()
  })
})

describe('normalizeGtin', () => {
  it('pads a UPC-A to GTIN-14 and keeps leading zeros as text', () => {
    expect(normalizeGtin('039800068194')).toEqual({ ok: true, gtin14: '00039800068194' })
  })

  it('accepts EAN-13 and GTIN-14', () => {
    expect(normalizeGtin('4006381333931')).toEqual({ ok: true, gtin14: '04006381333931' })
    expect(normalizeGtin('10012345678902')).toEqual({ ok: true, gtin14: '10012345678902' })
  })

  it('ignores spaces and hyphens typed by hand', () => {
    expect(normalizeGtin(' 0-39800-06819-4 ')).toEqual({ ok: true, gtin14: '00039800068194' })
  })

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['03980006819X', 'non_digit'],
    ['12345', 'bad_length'],
    ['73513537', 'bad_length'], // a valid EAN-8, refused because it could equally be a UPC-E
    ['01234565', 'bad_length'], // a UPC-E
    ['039800068195', 'bad_check_digit'],
    ['000000000000', 'all_zeros'],
  ])('rejects %j as %s', (input, reason) => {
    expect(normalizeGtin(input)).toEqual({ ok: false, reason })
  })
})

describe('isValidGtin', () => {
  it('mirrors normalizeGtin', () => {
    expect(isValidGtin('039800068194')).toBe(true)
    expect(isValidGtin('039800068195')).toBe(false)
  })
})
