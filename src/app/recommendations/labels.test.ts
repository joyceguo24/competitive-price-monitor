import { describe, expect, it } from 'vitest'
import { DEFAULTS } from '@/config/defaults'
import { ADVISORY_FLAGS } from '@/core/pricing/eligibility'
import { ENGINE_FLAGS, REASON_CODES } from '@/core/pricing/types'
import { FLAG_LABELS, reasonText } from './labels'

describe('recommendation labels', () => {
  it('names every reason a recommendation can carry in words of its own', () => {
    for (const code of REASON_CODES) {
      expect(reasonText(code), code).not.toBe(code.replaceAll('_', ' '))
    }
  })

  it('names every note a recommendation can carry', () => {
    for (const flag of [...ENGINE_FLAGS, ...ADVISORY_FLAGS]) {
      expect(FLAG_LABELS[flag], flag).toMatch(/\S/)
    }
  })

  it('says which kind of match a strategy does not act on, when the match is known', () => {
    expect(reasonText('match_type_not_allowed', 'equivalent')).toBe('Matched only in another pack size, which this strategy does not act on')
    expect(reasonText('match_type_not_allowed', 'comparable')).toBe('Matched only with a comparable product of another brand, which this strategy does not act on')
    expect(reasonText('match_type_not_allowed', 'exact')).toBe('The match is of a kind this strategy does not act on')
    expect(reasonText('match_type_not_allowed', null)).toBe('The match is of a kind this strategy does not act on')
    expect(reasonText('match_type_not_allowed')).toBe('The match is of a kind this strategy does not act on')
  })

  it('leaves every other reason as it is whatever the match', () => {
    expect(reasonText('no_match', 'equivalent')).toBe('No accepted match at the competitor')
    expect(reasonText('match_competitor', 'equivalent')).toBe('Matches the competitor')
  })

  it('says both doubts of a competitor price that holds ours', () => {
    expect(reasonText('competitor_price_in_doubt')).toBe('The competitor’s price is in doubt: it stands apart from another pack size, and its stock is not shown')
  })

  it('shows a reason this code does not know as stored', () => {
    expect(reasonText('some_later_reason')).toBe('some later reason')
  })

  it('reads a stored reason or match that is the name of a built-in property as any other it does not know', () => {
    expect(reasonText('constructor')).toBe('constructor')
    expect(reasonText('toString', 'toString')).toBe('toString')
    expect(reasonText('__proto__')).toBe('  proto  ')
    expect(reasonText('match_type_not_allowed', 'constructor')).toBe('The match is of a kind this strategy does not act on')
    expect(reasonText('match_type_not_allowed', '__proto__')).toBe('The match is of a kind this strategy does not act on')
  })

  it('speaks of one other pack size, which is right while two are what it takes to hold on that alone', () => {
    // A price that stands apart and is not held for it has fewer nearby pack sizes than this setting: one, today.
    // When the setting changes, reword the reason, the strategy's settings row and the note beside the strategy.
    expect(DEFAULTS.compare.outlier.minSiblingsToHold).toBe(2)
  })
})
