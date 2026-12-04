import { describe, expect, it } from 'vitest'
import { MATCH_STATUS_TONES, matchTypeTone } from './tones'

describe('the colour of a pair', () => {
  it('shows a person\'s decision strongly, a waiting pair as needing attention, and the rest quietly', () => {
    expect(MATCH_STATUS_TONES).toEqual({
      approved: 'success',
      rejected: 'danger',
      needs_review: 'warning',
      auto_accepted: 'info',
      auto_rejected: 'neutral',
      superseded: 'neutral',
    })
  })

  it('marks the same item most strongly and an unsettled pair as needing attention', () => {
    expect(matchTypeTone('exact')).toBe('accent')
    expect(matchTypeTone('equivalent')).toBe('info')
    expect(matchTypeTone('comparable')).toBe('neutral')
    expect(matchTypeTone('undetermined')).toBe('warning')
  })
})
