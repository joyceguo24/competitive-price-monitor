import { describe, expect, it } from 'vitest'
import { basisChangeText, confidenceBadgeText, packRatioText, reviewReasonText, ruleText } from './labels'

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

describe('the words for a pair, in the units of its category', () => {
  it('says how many times as many units their pack holds, and nothing for packs alike or unknown', () => {
    expect(packRatioText(15_000, 'cells')).toBe('Their pack holds 1.5 times as many cells as ours.')
    expect(packRatioText(20_000, 'bags')).toBe('Their pack holds 2 times as many bags as ours.')
    expect(packRatioText(10_000, 'cells')).toBe('')
    expect(packRatioText(null, 'bulbs')).toBe('')
  })

  it('says which unit was assumed for a pack that states no count, and words every other reason as before', () => {
    expect(reviewReasonText('assumed_pack_count', 'batteries')).toBe('No pack count was stated for one of these products, so one cell was assumed.')
    expect(reviewReasonText('assumed_pack_count', 'power_tools')).toBe('No pack count was stated for one of these products, so one item was assumed.')
    expect(reviewReasonText('llm_error', 'trash_bags')).toBe('The call to the adjudicator failed.')
    expect(reviewReasonText('some_new_reason', 'trash_bags')).toBe('some new reason')
  })

  it("names a pair's own keys when its identifiers and its attributes disagree, and keeps the batteries' words", () => {
    expect(reviewReasonText('normalization_conflict', 'batteries')).toBe(
      'The identifiers say these are one item, but the size, chemistry or pack count read for them do not agree or are missing. One of the two was probably read wrongly.',
    )
    expect(reviewReasonText('normalization_conflict', 'trash_bags')).toContain('the capacity, bag type, closure or pack count read for them do not agree')
  })

  it("describes a rule in the words of the pair's category", () => {
    expect(ruleText('R6', 'batteries')).toBe('Different brands in the same performance tier, with the same size and chemistry.')
    expect(ruleText('R6', 'power_tools')).toBe('A similar product in the same performance tier, with the same tool, voltage class and kit or bare tool.')
    expect(ruleText('R5', 'trash_bags')).toContain('Same brand, capacity and bag type')
    expect(ruleText('R2', 'light_bulbs')).toBe('Brand and model number are equal.')
  })

  it("names a changed value by the pair's key and in its words", () => {
    expect(basisChangeText('size', 'AA', 'batteries')).toEqual({ name: 'size', value: 'AA' })
    expect(basisChangeText('size', '13_gal', 'trash_bags')).toEqual({ name: 'capacity', value: '13 gal' })
    expect(basisChangeText('pack_count', null, 'trash_bags')).toEqual({ name: 'pack count', value: 'unknown' })
  })
})
