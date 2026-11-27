import { describe, expect, it } from 'vitest'
import { confidenceBadgeText } from './labels'

describe('confidenceBadgeText', () => {
  it("shows the rules' or the adjudicator's own estimate of the type they gave the pair", () => {
    expect(confidenceBadgeText({ status: 'auto_accepted', matchType: 'exact', confidence: 0.97 })).toBe('97% sure')
    expect(confidenceBadgeText({ status: 'auto_rejected', matchType: 'undetermined', confidence: 0.95 })).toBe('95% sure')
    // A rule's result held back for a person keeps its type, and so its estimate.
    expect(confidenceBadgeText({ status: 'needs_review', matchType: 'equivalent', confidence: 0.9 })).toBe('90% sure')
    expect(confidenceBadgeText({ status: 'superseded', matchType: 'comparable', confidence: 0.5 })).toBe('50% sure')
  })

  it('shows nothing for a pair that waits undecided, whatever a hesitant adjudicator said', () => {
    expect(confidenceBadgeText({ status: 'needs_review', matchType: 'undetermined', confidence: 0 })).toBe('')
    expect(confidenceBadgeText({ status: 'needs_review', matchType: 'undetermined', confidence: 0.6 })).toBe('')
  })

  it('shows nothing beside a decision a person made: the type shown is theirs, and the estimate was of another claim', () => {
    // The rules could not settle this pair: "0% sure" beside "Approved" would mislead.
    expect(confidenceBadgeText({ status: 'approved', matchType: 'exact', confidence: 0 })).toBe('')
    // A comparable at 0.70 approved as the same item: the 70% was never an estimate of "same item".
    expect(confidenceBadgeText({ status: 'approved', matchType: 'exact', confidence: 0.7 })).toBe('')
    expect(confidenceBadgeText({ status: 'rejected', matchType: 'equivalent', confidence: 0.9 })).toBe('')
  })

  it('shows nothing where nobody estimated anything', () => {
    expect(confidenceBadgeText({ status: 'superseded', matchType: 'undetermined', confidence: 0 })).toBe('')
  })
})
