import { describe, expect, it } from 'vitest'
import { indexText, moneyText, percentText, signedMoneyText, signedPercentText } from './format'

describe('pricing page formats', () => {
  it('writes basis points as a percentage with at most one decimal', () => {
    expect(percentText(1_500)).toBe('15%')
    expect(percentText(1_513)).toBe('15.1%')
    expect(percentText(3_326)).toBe('33.3%')
    expect(percentText(0)).toBe('0%')
    expect(percentText(10_000)).toBe('100%')
    expect(percentText(-1_111)).toBe('-11.1%')
  })

  it('signs a change in percent, and writes no sign for none', () => {
    expect(signedPercentText(1_111)).toBe('+11.1%')
    expect(signedPercentText(-1_111)).toBe('-11.1%')
    expect(signedPercentText(0)).toBe('0%')
    // Too small to show is still not written as a signed nothing.
    expect(signedPercentText(2)).toBe('0%')
    expect(signedPercentText(-2)).toBe('0%')
  })

  it('writes a price index with parity at 100 and always one decimal', () => {
    expect(indexText(10_000)).toBe('100.0')
    expect(indexText(10_244)).toBe('102.4')
    expect(indexText(9_773)).toBe('97.7')
  })

  it('writes money, signed where a change is meant', () => {
    expect(moneyText(899)).toBe('$8.99')
    expect(signedMoneyText(101)).toBe('+$1.01')
    expect(signedMoneyText(-1_010)).toBe('-$10.10')
    expect(signedMoneyText(0)).toBe('$0.00')
    expect(signedMoneyText(123_456)).toBe('+$1,234.56')
  })
})
