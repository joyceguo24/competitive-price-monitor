import { describe, expect, it } from 'vitest'
import type { EvidenceSide } from '@/core/match/types'
import type { Match, ProposedMatch } from '@/db/repositories/matches'
import { planWrites, type EvaluatedProduct } from './match-plan'

const SIDE: EvidenceSide = {
  brand: 'energizer', model: null, upc: null, in_scope: true, size: 'AA', chemistry: 'alkaline', rechargeable: 'no',
  pack_count: 8, pack_assumed: false, product_line: 'max', tier: 'standard', has_conflict: false,
}
const BASIS = { brand: 'energizer', size: 'AA', chemistry: 'alkaline', pack_count: 8, product_line: 'max' }
const WAS = { status: 'auto_accepted', match_type: 'exact' }
const evidence = (decidedOn: unknown = null): string => JSON.stringify({ schema_version: 1, rule: 'R3', source: SIDE, target: SIDE, verdict: null, decided_on: decidedOn })

const proposed = (targetProductId: number, overrides: Partial<ProposedMatch> = {}): ProposedMatch => ({
  sourceProductId: 1, targetProductId, matchType: 'exact', confidence: 0.9, method: 'attributes', packRatioBps: 10_000, evidence: evidence(),
  llmCallId: null, algorithmVersion: 1, status: 'auto_accepted', reviewReason: null, ...overrides,
})
const stored = (id: number, targetProductId: number, overrides: Partial<Match> = {}): Match => ({
  ...proposed(targetProductId), id, needsRecheck: false, reviewedAt: null, reviewNote: null, createdAt: 1, updatedAt: 1, ...overrides,
})
const everyone = (overrides: Record<number, Partial<EvaluatedProduct>> = {}): ReadonlyMap<number, EvaluatedProduct> =>
  new Map([1, 2, 3, 4].map((id) => [id, { isActive: true, evidence: SIDE, ...overrides[id] }]))

describe('planWrites', () => {
  it('writes what is new or different and leaves the rest', () => {
    const plan = planWrites([proposed(2), proposed(3, { confidence: 0.97 }), proposed(4)], [stored(10, 2), stored(11, 3)], everyone())
    expect(plan).toEqual({ toWrite: [proposed(3, { confidence: 0.97 }), proposed(4)], toSupersede: [], toRecheck: [], unchanged: 1, decisionsKept: 0 })
  })

  it.each(['matchType', 'method', 'packRatioBps', 'evidence', 'llmCallId', 'algorithmVersion', 'status', 'reviewReason'] as const)('sees a change in %s', (column) => {
    const changed = { matchType: 'equivalent', method: 'llm', packRatioBps: 20_000, evidence: evidence({ source: BASIS, target: BASIS, was: WAS }), llmCallId: 5, algorithmVersion: 2, status: 'needs_review', reviewReason: 'attribute_conflict' } as const
    expect(planWrites([proposed(2, { [column]: changed[column] })], [stored(10, 2)], everyone()).toWrite).toHaveLength(1)
  })

  it('never plans a write for a pair a person decided', () => {
    const plan = planWrites([proposed(2, { algorithmVersion: 2 }), proposed(3, { algorithmVersion: 2 })], [stored(10, 2, { status: 'approved' }), stored(11, 3, { status: 'rejected' })], everyone())
    expect(plan).toMatchObject({ toWrite: [], toSupersede: [], unchanged: 0, decisionsKept: 2 })
  })

  it('supersedes a run-written pair that is no longer produced, once, and only between products still on sale', () => {
    const existing = [
      stored(10, 2),
      stored(11, 3, { status: 'needs_review' }),
      stored(12, 4, { status: 'superseded' }),
      stored(13, 9, { status: 'auto_rejected' }),
    ]
    expect(planWrites([], existing, everyone()).toSupersede).toEqual([{ id: 10, updatedAt: 1 }, { id: 11, updatedAt: 1 }])
    expect(planWrites([], existing, everyone({ 2: { isActive: false } })).toSupersede).toEqual([{ id: 11, updatedAt: 1 }])
    expect(planWrites([], existing, everyone({ 1: { isActive: false } })).toSupersede).toEqual([])
    expect(planWrites([], [stored(14, 2, { status: 'approved' }), stored(15, 3, { status: 'rejected' })], everyone()).toSupersede).toEqual([])
  })

  it('writes a superseded pair again when it is produced again', () => {
    expect(planWrites([proposed(2)], [stored(10, 2, { status: 'superseded' })], everyone()).toWrite).toEqual([proposed(2)])
  })

  it('flags a decided pair when a value the decision rested on has changed, on either side, once', () => {
    const decided = (id: number, target: number, overrides: Partial<Match> = {}) => stored(id, target, { status: 'approved', evidence: evidence({ source: BASIS, target: BASIS, was: WAS }), ...overrides })
    const packChanged = everyone({ 2: { evidence: { ...SIDE, pack_count: 16 } } })
    expect(planWrites([], [decided(10, 2), decided(11, 3)], packChanged).toRecheck.map((match) => match.id)).toEqual([10])
    expect(planWrites([], [decided(10, 2), decided(11, 3)], everyone({ 1: { evidence: { ...SIDE, product_line: null } } })).toRecheck.map((match) => match.id)).toEqual([10, 11])
    expect(planWrites([], [decided(10, 2, { status: 'rejected' })], packChanged).toRecheck.map((match) => match.id)).toEqual([10])
    expect(planWrites([], [decided(10, 2, { needsRecheck: true })], packChanged).toRecheck).toEqual([])
    // A value no decision rests on, a run-written pair, and a product that was not read change nothing.
    expect(planWrites([], [decided(10, 2)], everyone({ 2: { evidence: { ...SIDE, tier: 'premium', model: 'X' } } })).toRecheck).toEqual([])
    expect(planWrites([proposed(2)], [stored(10, 2, { evidence: evidence({ source: BASIS, target: BASIS, was: WAS }) })], packChanged).toRecheck).toEqual([])
    expect(planWrites([], [decided(10, 9)], packChanged).toRecheck).toEqual([])
  })

  it('cannot flag a decision whose evidence is unreadable or records no basis', () => {
    const packChanged = everyone({ 2: { evidence: { ...SIDE, pack_count: 16 } } })
    expect(planWrites([], [stored(10, 2, { status: 'approved', evidence: 'not json' }), stored(11, 2, { status: 'approved', sourceProductId: 3 })], packChanged).toRecheck).toEqual([])
  })
})
