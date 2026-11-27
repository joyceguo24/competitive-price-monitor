import { describe, expect, it } from 'vitest'
import { basisKeyOf, callsOneBrandAnother, contradictsItself, contradictsNormalizer, decisionBasisOf, isSameBasis, leavesReadingOut, resolveOutcome } from './outcome'
import { verdictSchema, type Verdict } from './verdict'
import type { EvidenceSide, Proposal } from './types'

const SIDE: EvidenceSide = {
  brand: 'duracell', model: null, upc: null, in_scope: true, size: 'CR2032', chemistry: 'lithium_primary', rechargeable: 'no',
  pack_count: 4, pack_assumed: false, product_line: null, tier: 'unknown', has_conflict: false,
}

const proposal = (overrides: Partial<Proposal> = {}): Proposal => ({
  sourceId: 1, targetId: 2, rule: 'R3', matchType: 'exact', confidence: 0.9, method: 'attributes', packRatioBps: 10_000,
  reviewReason: null, needsAdjudication: false, source: SIDE, target: SIDE, ...overrides,
})
const ambiguous = (overrides: Partial<Proposal> = {}): Proposal =>
  proposal({ rule: 'R5', matchType: 'undetermined', confidence: 0, needsAdjudication: true, ...overrides })

const verdict = (overrides: Partial<Verdict> = {}): Verdict => ({
  relationship: 'exact', confidence: 0.95, source_size: 'CR2032', target_size: 'CR2032', source_pack_count: 4, target_pack_count: 4,
  differences: [], rationale: 'Same coin cell, same count.', ...overrides,
})
const said = (overrides: Partial<Verdict> = {}) => ({ kind: 'verdict', verdict: verdict(overrides) }) as const
const MIN = 0.9

describe('resolveOutcome', () => {
  it("accepts a rule's result as it is, and holds it for review when the pair was flagged", () => {
    expect(resolveOutcome(proposal(), null, MIN)).toEqual({ matchType: 'exact', confidence: 0.9, method: 'attributes', status: 'auto_accepted', reviewReason: null })
    expect(resolveOutcome(proposal({ reviewReason: 'assumed_pack_count' }), null, MIN)).toMatchObject({ status: 'needs_review', reviewReason: 'assumed_pack_count' })
    // A verdict offered for a pair the rules settled is not used.
    expect(resolveOutcome(proposal(), said({ relationship: 'not_match' }), MIN)).toMatchObject({ matchType: 'exact', method: 'attributes', status: 'auto_accepted' })
  })

  it.each([
    [null, 'llm_unavailable'],
    [{ kind: 'unavailable', reason: 'budget_exhausted' } as const, 'budget_exhausted'],
    [{ kind: 'unavailable', reason: 'llm_refused' } as const, 'llm_refused'],
  ])('leaves an ambiguous pair undetermined for a person when the adjudicator gave no verdict (%#)', (adjudication, reason) => {
    expect(resolveOutcome(ambiguous(), adjudication, MIN)).toEqual({ matchType: 'undetermined', confidence: 0, method: 'attributes', status: 'needs_review', reviewReason: reason })
  })

  it('accepts a confident match verdict and rejects a confident not-a-match', () => {
    expect(resolveOutcome(ambiguous(), said({ confidence: 0.9 }), MIN)).toEqual({ matchType: 'exact', confidence: 0.9, method: 'llm', status: 'auto_accepted', reviewReason: null })
    expect(resolveOutcome(ambiguous({ packRatioBps: 20_000, target: { ...SIDE, pack_count: 8 } }), said({ relationship: 'equivalent', target_pack_count: 8 }), MIN)).toMatchObject({ matchType: 'equivalent', status: 'auto_accepted' })
    expect(resolveOutcome(ambiguous(), said({ relationship: 'not_match', confidence: 0.97 }), MIN)).toEqual({ matchType: 'undetermined', confidence: 0.97, method: 'llm', status: 'auto_rejected', reviewReason: null })
  })

  it('sends anything below the bar to a person, undetermined, whichever way the verdict leaned', () => {
    expect(resolveOutcome(ambiguous(), said({ confidence: 0.89 }), MIN)).toEqual({ matchType: 'undetermined', confidence: 0.89, method: 'llm', status: 'needs_review', reviewReason: 'llm_low_confidence' })
    expect(resolveOutcome(ambiguous(), said({ relationship: 'not_match', confidence: 0.5 }), MIN)).toMatchObject({ status: 'needs_review', reviewReason: 'llm_low_confidence' })
  })

  it('never accepts a confident verdict for a pair that was flagged: the flag wins', () => {
    expect(resolveOutcome(ambiguous({ reviewReason: 'attribute_conflict' }), said(), MIN)).toMatchObject({ matchType: 'exact', method: 'llm', status: 'needs_review', reviewReason: 'attribute_conflict' })
    expect(resolveOutcome(ambiguous({ reviewReason: 'assumed_pack_count' }), said({ relationship: 'not_match', confidence: 0.99 }), MIN)).toMatchObject({ matchType: 'undetermined', method: 'llm', status: 'needs_review', reviewReason: 'assumed_pack_count' })
  })

  it('sends a confident "comparable" for two products of one brand to a person, and stores the pair as not settled', () => {
    // A comparable is a product of another brand. Stored as said, one click on Approve would keep that for two Duracells.
    expect(resolveOutcome(ambiguous(), said({ relationship: 'comparable', confidence: 0.99 }), MIN)).toEqual({ matchType: 'undetermined', confidence: 0.99, method: 'llm', status: 'needs_review', reviewReason: 'llm_cross_check' })
    // With another brand on file the answer fits, and is taken like any other.
    expect(resolveOutcome(ambiguous({ target: { ...SIDE, brand: 'energizer' } }), said({ relationship: 'comparable', confidence: 0.99 }), MIN)).toMatchObject({ matchType: 'comparable', status: 'auto_accepted' })
  })

  it.each([
    ['a pack count the normalizer did not', { source_pack_count: 8 }],
    ['a size the normalizer did not', { target_size: 'CR2025' as const }],
  ])('sends a verdict that read %s to a person, however confident', (_label, overrides) => {
    expect(resolveOutcome(ambiguous(), said({ confidence: 0.99, ...overrides }), MIN)).toMatchObject({ matchType: 'exact', status: 'needs_review', reviewReason: 'llm_cross_check' })
    expect(resolveOutcome(ambiguous(), said({ relationship: 'not_match', confidence: 0.99, ...overrides }), MIN)).toMatchObject({ status: 'needs_review', reviewReason: 'llm_cross_check' })
  })
})

describe('contradictsNormalizer', () => {
  it('lets a value the model did not read, or the normalizer does not know, pass', () => {
    expect(contradictsNormalizer(ambiguous(), verdict({ source_pack_count: null, target_size: null }))).toBe(false)
    const unknown = { ...SIDE, size: 'unknown' as const, pack_count: null }
    expect(contradictsNormalizer(ambiguous({ source: unknown, packRatioBps: null }), verdict({ source_size: 'CR2025', source_pack_count: 9 }))).toBe(false)
  })

  it('refuses "the same item" for two packs of different sizes', () => {
    const packs = ambiguous({ packRatioBps: 20_000, target: { ...SIDE, pack_count: 8 } })
    expect(contradictsNormalizer(packs, verdict({ target_pack_count: 8 }))).toBe(true)
    expect(contradictsNormalizer(packs, verdict({ relationship: 'equivalent', target_pack_count: 8 }))).toBe(false)
  })
})

describe('callsOneBrandAnother', () => {
  it('is a "comparable" for two products the normalizer reads as one brand', () => {
    expect(callsOneBrandAnother(ambiguous(), verdict({ relationship: 'comparable' }))).toBe(true)
    for (const relationship of ['exact', 'equivalent', 'not_match'] as const) expect(callsOneBrandAnother(ambiguous(), verdict({ relationship }))).toBe(false)
  })

  it('is nothing the answer could contradict when another brand is on file, or none on a side', () => {
    expect(callsOneBrandAnother(ambiguous({ target: { ...SIDE, brand: 'energizer' } }), verdict({ relationship: 'comparable' }))).toBe(false)
    expect(callsOneBrandAnother(ambiguous({ target: { ...SIDE, brand: null } }), verdict({ relationship: 'comparable' }))).toBe(false)
    expect(callsOneBrandAnother(ambiguous({ source: { ...SIDE, brand: null }, target: { ...SIDE, brand: null } }), verdict({ relationship: 'comparable' }))).toBe(false)
  })
})

describe('a verdict that cannot be checked', () => {
  it.each([['source_size'], ['target_size'], ['source_pack_count'], ['target_pack_count']] as const)('goes to a person when %s was left out, however confident and whatever it said', (field) => {
    expect(leavesReadingOut(verdict({ [field]: null }))).toBe(true)
    for (const relationship of ['exact', 'comparable', 'not_match'] as const) {
      expect(resolveOutcome(ambiguous(), said({ relationship, confidence: 0.99, [field]: null }), MIN)).toMatchObject({ method: 'llm', status: 'needs_review', reviewReason: 'llm_cross_check' })
    }
  })

  it('goes to a person when it calls two packs of the same size "another pack size"', () => {
    expect(leavesReadingOut(verdict())).toBe(false)
    expect(contradictsNormalizer(ambiguous(), verdict({ relationship: 'equivalent' }))).toBe(true)
    expect(resolveOutcome(ambiguous(), said({ relationship: 'equivalent', confidence: 0.99 }), MIN)).toMatchObject({ status: 'needs_review', reviewReason: 'llm_cross_check' })
  })
})

describe('a verdict that does not fit its own readings', () => {
  // The normalizer knows no pack count for their product, so only the verdict's own readings can show the contradiction.
  const noCount = () => ambiguous({ packRatioBps: null, target: { ...SIDE, pack_count: null } })

  it.each([
    ['the same item for two pack counts', { relationship: 'exact', target_pack_count: 8 }],
    ['another pack size for two equal pack counts', { relationship: 'equivalent' }],
    ['a match between two sizes', { relationship: 'comparable', target_size: 'CR2025' }],
  ] as const)('goes to a person when it says %s, even where the normalizer has nothing to compare', (_label, overrides) => {
    expect(contradictsItself(verdict(overrides))).toBe(true)
    expect(resolveOutcome(noCount(), said({ confidence: 0.99, ...overrides }), MIN)).toMatchObject({ status: 'needs_review', reviewReason: 'llm_cross_check' })
  })

  it('lets a consistent verdict, and any not-a-match, through', () => {
    expect(contradictsItself(verdict())).toBe(false)
    expect(contradictsItself(verdict({ relationship: 'equivalent', target_pack_count: 8 }))).toBe(false)
    expect(contradictsItself(verdict({ relationship: 'not_match', target_size: 'CR2025', target_pack_count: 8 }))).toBe(false)
    expect(contradictsItself(verdict({ source_pack_count: null, target_size: null }))).toBe(false)
  })
})

describe('verdictSchema', () => {
  it('accepts a full answer and refuses one that is out of range, vague or padded', () => {
    expect(verdictSchema.parse(verdict())).toEqual(verdict())
    for (const bad of [{ confidence: 1.2 }, { relationship: 'similar' }, { source_pack_count: 0 }, { target_size: 'unknown' }, { rationale: '' }, { rationale: 'x'.repeat(2_001) }, { extra: true }]) {
      expect(verdictSchema.safeParse({ ...verdict(), ...bad }).success).toBe(false)
    }
  })
})

describe('decision basis', () => {
  it('compares the five values a decision rests on and nothing else', () => {
    const basis = decisionBasisOf(SIDE)
    expect(basis).toEqual({ brand: 'duracell', size: 'CR2032', chemistry: 'lithium_primary', pack_count: 4, product_line: null })
    expect(isSameBasis(basis, decisionBasisOf({ ...SIDE, model: 'DL2032', tier: 'premium', upc: '1', has_conflict: true }))).toBe(true)
    expect(basisKeyOf(SIDE, SIDE)).toBe(basisKeyOf({ ...SIDE, tier: 'premium' }, { ...SIDE, model: 'X' }))
    expect(basisKeyOf({ ...SIDE, brand: 'b'.repeat(5_000) }, SIDE)).toMatch(/^[0-9a-f]{64}$/)
    expect(basisKeyOf(SIDE, { ...SIDE, pack_count: 6 })).not.toBe(basisKeyOf({ ...SIDE, pack_count: 6 }, SIDE))
    for (const changed of [{ brand: 'energizer' }, { size: 'CR2025' as const }, { chemistry: 'alkaline' as const }, { pack_count: 6 }, { product_line: 'coppertop' }]) {
      expect(isSameBasis(basis, decisionBasisOf({ ...SIDE, ...changed }))).toBe(false)
    }
  })
})
