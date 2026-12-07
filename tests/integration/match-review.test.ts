import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DbError } from '@/db/errors'
import { loadMatchAudit } from '@/db/queries/match-audit'
import { reviewMatch, reviewSchema, type ReviewInput } from '@/db/match-review'
import { createMatchRepository, type Match } from '@/db/repositories/matches'
import { createMatchBench, type MatchBench } from './match-helpers'
import { createStageHarness, type StageHarness } from './stage-helpers'

const MAX_8 = 'Energizer MAX Alkaline AA Batteries (8-Pack)'
const MAX_24 = 'MAX AA Batteries (24-Pack), Double A Alkaline Batteries'

const BASIS = 'a'.repeat(64)

describe('reviewing a match', () => {
  let harness: StageHarness
  let bench: MatchBench
  let match: Match

  beforeEach(async () => {
    harness = createStageHarness()
    bench = createMatchBench(harness)
    const ours = bench.ours({ title: MAX_8 })
    const theirs = bench.theirs({ title: MAX_24 })
    await bench.match()
    match = bench.pair(ours, theirs) as Match
    harness.advance()
  })
  afterEach(() => harness.destroy())

  const input = (overrides: Partial<ReviewInput> = {}): ReviewInput => ({ ...bench.reviewInput(match, 'approve'), seenUpdatedAt: match.updatedAt, ...overrides })
  const review = (overrides: Partial<ReviewInput> = {}) => reviewMatch(harness.database.db, input(overrides), harness.now())
  const codeOf = (attempt: () => unknown): string => {
    try {
      attempt()
    } catch (error) {
      return error instanceof DbError ? error.code : 'not a DbError'
    }
    return 'no error'
  }

  it('approves a pair as it stands, as another type, or rejects it', () => {
    const approved = review({ note: 'Checked on both sites' })
    expect(approved).toMatchObject({ status: 'approved', matchType: 'equivalent', reviewNote: 'Checked on both sites', reviewedAt: harness.now(), updatedAt: harness.now(), needsRecheck: false })
    // What the run found stays on the row: only the decision is added.
    expect(approved).toMatchObject({ confidence: match.confidence, method: match.method, packRatioBps: match.packRatioBps, algorithmVersion: match.algorithmVersion, createdAt: match.createdAt })
    expect(bench.evidenceOf(approved)).toMatchObject({ rule: 'R4', decided_on: { source: { pack_count: 8 }, target: { pack_count: 24 } } })

    harness.advance()
    const retyped = review({ seenUpdatedAt: approved.updatedAt, matchType: 'comparable' })
    expect(retyped).toMatchObject({ status: 'approved', matchType: 'comparable', reviewNote: null })
    harness.advance()
    expect(review({ seenUpdatedAt: retyped.updatedAt, decision: 'reject', matchType: 'exact' })).toMatchObject({ status: 'rejected', matchType: 'comparable' })
  })

  it('remembers what the pair was before the first decision, and scores decisions against it', () => {
    const none = { audited: 0, agreed: 0, precision: null }
    expect(loadMatchAudit(harness.database.db)).toEqual({ exact: none, equivalent: none })
    const approved = review()
    expect(bench.evidenceOf(approved).decided_on?.was).toEqual({ status: 'auto_accepted', match_type: 'equivalent' })
    expect(loadMatchAudit(harness.database.db)).toEqual({ exact: none, equivalent: { audited: 1, agreed: 1, precision: 1 } })

    // Deciding again, as another type or as a rejection, is still scored against what the matching said first.
    harness.advance()
    const retyped = review({ seenUpdatedAt: approved.updatedAt, matchType: 'comparable' })
    expect(bench.evidenceOf(retyped).decided_on?.was).toEqual({ status: 'auto_accepted', match_type: 'equivalent' })
    expect(loadMatchAudit(harness.database.db).equivalent).toEqual({ audited: 1, agreed: 0, precision: 0 })
    harness.advance()
    const rejected = review({ seenUpdatedAt: retyped.updatedAt, decision: 'reject' })
    expect(bench.evidenceOf(rejected).decided_on?.was).toEqual({ status: 'auto_accepted', match_type: 'equivalent' })
    expect(loadMatchAudit(harness.database.db).equivalent).toEqual({ audited: 1, agreed: 0, precision: 0 })
  })

  it('leaves a pair that was waiting for review out of the audit score', () => {
    harness.database.sqlite.prepare("update matches set status = 'needs_review', review_reason = 'attribute_conflict'").run()
    const decided = reviewMatch(harness.database.db, bench.reviewInput(match, 'approve'), harness.now())
    expect(bench.evidenceOf(decided).decided_on?.was).toEqual({ status: 'needs_review', match_type: 'equivalent' })
    expect(loadMatchAudit(harness.database.db).equivalent.audited).toBe(0)
  })

  it('refuses a decision made on an out-of-date page, and changes nothing', () => {
    const first = review()
    expect(codeOf(() => review({ decision: 'reject' }))).toBe('out_of_date')
    expect(createMatchRepository(harness.database.db).findById(match.id)).toEqual(first)
    // Two decisions in the same millisecond still get different stamps.
    const second = review({ seenUpdatedAt: first.updatedAt, decision: 'reject' })
    expect(second.updatedAt).toBe(first.updatedAt + 1)
    expect(createMatchRepository(harness.database.db).decide(match.id, first.updatedAt, { status: 'approved', matchType: 'exact', evidence: second.evidence, note: null }, harness.now())).toBeNull()
  })

  it('refuses a decision when a product changed after the page was loaded, even though the pair itself did not', async () => {
    const seen = input()
    harness.database.sqlite.prepare("update products set title = 'MAX AA Batteries (16-Pack), Double A Alkaline Batteries' where id = ?").run(match.targetProductId)
    await bench.normalize()
    expect(codeOf(() => reviewMatch(harness.database.db, seen, harness.now()))).toBe('out_of_date')
    expect(createMatchRepository(harness.database.db).findById(match.id)).toEqual(match)
    // Loaded again, the page shows 16 and the decision is recorded against 16.
    expect(bench.evidenceOf(reviewMatch(harness.database.db, bench.reviewInput(match, 'approve'), harness.now())).decided_on?.target.pack_count).toBe(16)
  })

  it('refuses an unknown match, a superseded one, and approving a pair without saying what it is', () => {
    expect(codeOf(() => review({ matchId: 999_999 }))).toBe('not_found')
    const repository = createMatchRepository(harness.database.db)
    harness.database.sqlite.prepare("update matches set match_type = 'undetermined' where id = ?").run(match.id)
    expect(codeOf(() => review())).toBe('invalid_input')
    expect(review({ matchType: 'exact' })).toMatchObject({ status: 'approved', matchType: 'exact' })

    harness.database.sqlite.prepare("update matches set status = 'superseded' where id = ?").run(match.id)
    const superseded = repository.findById(match.id) as Match
    expect(codeOf(() => review({ seenUpdatedAt: superseded.updatedAt }))).toBe('invalid_input')
    expect(repository.decide(match.id, superseded.updatedAt, { status: 'approved', matchType: 'exact', evidence: superseded.evidence, note: null }, harness.now())).toBeNull()
    expect(repository.findById(match.id)).toEqual(superseded)
  })

  it('rejects an undetermined pair without asking for a type', () => {
    harness.database.sqlite.prepare("update matches set match_type = 'undetermined' where id = ?").run(match.id)
    expect(review({ decision: 'reject' })).toMatchObject({ status: 'rejected', matchType: 'undetermined' })
  })

  it('reads a decision from a form, and refuses one that is malformed', () => {
    expect(reviewSchema.parse({ matchId: '12', seenUpdatedAt: '1795500000000', seenBasis: BASIS, decision: 'approve', matchType: 'exact', note: '  fine  ' })).toEqual({ matchId: 12, seenUpdatedAt: 1_795_500_000_000, seenBasis: BASIS, decision: 'approve', matchType: 'exact', note: 'fine' })
    expect(reviewSchema.parse({ matchId: 1, seenUpdatedAt: 0, seenBasis: BASIS, decision: 'reject', note: '   ' })).toEqual({ matchId: 1, seenUpdatedAt: 0, seenBasis: BASIS, decision: 'reject', note: null })
    expect(reviewSchema.parse({ matchId: 1, seenUpdatedAt: 0, seenBasis: BASIS, decision: 'reject', note: null }).note).toBeNull()
    for (const bad of [{ matchId: '0' }, { matchId: '1 or 1=1' }, { decision: 'delete' }, { matchType: 'undetermined' }, { note: 'x'.repeat(501) }, { seenUpdatedAt: '-1' }, { seenBasis: '' }, { seenBasis: 'x'.repeat(1_001) }, { seenBasis: undefined }]) {
      expect(reviewSchema.safeParse({ matchId: 1, seenUpdatedAt: 1, seenBasis: BASIS, decision: 'approve', ...bad }).success).toBe(false)
    }
  })
})

describe('match repository guards', () => {
  let harness: StageHarness
  let bench: MatchBench

  beforeEach(() => {
    harness = createStageHarness()
    bench = createMatchBench(harness)
  })
  afterEach(() => harness.destroy())

  it.each(['approved', 'rejected'] as const)('cannot rewrite or supersede a pair that is %s, whatever the caller asks', async (status) => {
    const ours = bench.ours({ title: MAX_8 })
    const theirs = bench.theirs({ title: MAX_24 })
    await bench.match()
    const repository = createMatchRepository(harness.database.db)
    const match = bench.pair(ours, theirs) as Match
    harness.database.sqlite.prepare('update matches set status = ? where id = ?').run(status, match.id)
    const decided = repository.findById(match.id)

    const rewrite = {
      sourceProductId: match.sourceProductId, targetProductId: match.targetProductId, matchType: 'exact', confidence: 1, method: match.method,
      packRatioBps: match.packRatioBps, evidence: match.evidence, llmCallId: null, algorithmVersion: 9, status: 'auto_accepted', reviewReason: null,
    } as const
    expect(repository.writeProposed(rewrite, harness.now() + 5)).toBe(false)
    expect(repository.supersede(match.id, match.updatedAt, harness.now() + 5)).toBe(false)
    expect(repository.findById(match.id)).toEqual(decided)

    // The one thing a run may do to it: raise the flag, once.
    // ... and only on the row as the run read it.
    expect(repository.flagRecheck(match.id, match.updatedAt - 1, harness.now() + 6)).toBe(false)
    expect(repository.flagRecheck(match.id, match.updatedAt, harness.now() + 6)).toBe(true)
    expect(repository.flagRecheck(match.id, harness.now() + 6, harness.now() + 7)).toBe(false)
    expect(repository.findById(match.id)).toEqual({ ...decided, needsRecheck: true, updatedAt: harness.now() + 6 })
  })

  it('does not flag a pair no person decided, and reads only pairs between the two retailers asked for', async () => {
    const ours = bench.ours({ title: MAX_8 })
    const theirs = bench.theirs({ title: MAX_24 })
    await bench.match()
    const repository = createMatchRepository(harness.database.db)
    const match = bench.pair(ours, theirs) as Match
    expect(repository.flagRecheck(match.id, match.updatedAt, harness.now())).toBe(false)
    // A row that changed after the run read it is not superseded; the row as read is, and its stamp moves even within one millisecond.
    expect(repository.supersede(match.id, match.updatedAt - 1, harness.now())).toBe(false)
    expect(repository.supersede(match.id, match.updatedAt, match.updatedAt)).toBe(true)
    expect(repository.findById(match.id)).toMatchObject({ status: 'superseded', updatedAt: match.updatedAt + 1 })
    expect(repository.findBetween(harness.lowes.id, harness.homeDepot.id)).toHaveLength(1)
    expect(repository.findBetween(harness.homeDepot.id, harness.lowes.id)).toEqual([])
    expect(repository.findById(999_999)).toBeNull()
  })
})
