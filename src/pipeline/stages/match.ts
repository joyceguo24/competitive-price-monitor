import { proposeMatches } from '@/core/match/engine'
import { resolveOutcome, type MatchOutcome, type UnavailableReason } from '@/core/match/outcome'
import { evidenceOf, isBlockable, isMatchable, isSameSide } from '@/core/match/rules'
import type { MatchCandidate, MatchSettings, Proposal } from '@/core/match/types'
import { type Db, writeTransaction } from '@/db/connection'
import { matchEvidenceSchema, readJsonColumn, serializeJsonColumn } from '@/db/json-columns'
import { toMatchCandidate } from '@/db/match-candidate'
import { createMatchRepository, isDecided, type Match, type ProposedMatch } from '@/db/repositories/matches'
import { createPipelineRunRepository, type PipelineRun } from '@/db/repositories/pipeline-runs'
import { createProductNormalizationRepository } from '@/db/repositories/product-normalization'
import type { Product } from '@/db/repositories/products'
import { createRetailerRepository, type Retailer } from '@/db/repositories/retailers'
import type { Logger } from '@/lib/logger'
import { StageInterrupt, type StageContext, type StageHandler, type StageResult } from '../stage'
import type { AdjudicatedPair, Adjudicator } from './adjudication'
import { planWrites, type EvaluatedProduct, type WritePlan } from './match-plan'

/**
 * Pairs our products with each competitor's (design doc 7). The rules run on
 * the normalized attributes alone and call nothing. Pairs the rules cannot
 * settle go to the adjudicator when there is one; without it they wait for a
 * person, and the stage still succeeds.
 *
 * Every pair is worked out afresh on every run and only what differs from
 * what is on file is written, so a second run writes nothing. A pair a person
 * approved or rejected is never rewritten.
 */

export type MatchDeps = Readonly<{
  db: Db
  /** The algorithm version stamped on every match (`MATCH_ALGORITHM_VERSION`). Passed in so a test can stand in a new one. */
  version: number
  settings: MatchSettings
  minAutoConfidence: number
  /** Null until the adjudicator is switched on: unsettled pairs then go to a person. */
  adjudicator: Adjudicator | null
  writeBatchSize: number
  now: () => number
  log: Logger
}>

/** `startedAt`: when this job began matching, which the adjudicator's time limit is counted from. */
type Work = Readonly<{ deps: MatchDeps; context: StageContext; run: PipelineRun; self: Retailer; startedAt: number }>
/** `paidMicrousd`: what this run paid the adjudicator for the pair, in millionths of a dollar. */
type Settled = Readonly<{ proposal: Proposal; outcome: MatchOutcome; row: ProposedMatch; paidMicrousd: number }>
type Stats = Readonly<Record<string, number>>

/**
 * Reasons that mean the adjudicator could not finish and trying again may
 * help. Having no key is not one of them, and neither is an answer the model
 * gave that settles nothing (a refusal, a cut-off or unreadable answer): that
 * answer is on file, asking again returns it, and the pair waits for a person.
 */
const GAVE_UP: ReadonlySet<string> = new Set<UnavailableReason>(['llm_error', 'budget_exhausted', 'llm_out_of_time'])

const MICROUSD_PER_CENT = 10_000
const NO_ANSWER: AdjudicatedPair = { adjudication: { kind: 'unavailable', reason: 'llm_error' }, llmCallId: null }
const failed = (errorCode: string, errorDetail: string): StageResult => ({ status: 'failed', errorCode, errorDetail })
const countWhere = <T>(items: readonly T[], test: (item: T) => boolean): number => items.filter(test).length
const batchesOf = <T>(items: readonly T[], size: number): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size))

/**
 * A verdict already stored for a pair stands for as long as both products
 * read the same and the algorithm is the same. So a run with no adjudicator,
 * or one that ran out of budget, never throws away an answer that was paid
 * for, and a pair is not sent back to review by a run that learned nothing.
 */
function storedAnswer(deps: MatchDeps, proposal: Proposal, stored: Match | undefined): AdjudicatedPair | null {
  if (stored === undefined || stored.method !== 'llm' || stored.algorithmVersion !== deps.version) return null
  const evidence = readJsonColumn(matchEvidenceSchema, stored.evidence)
  if (evidence === null || evidence.verdict === null) return null
  if (!isSameSide(evidence.source, proposal.source) || !isSameSide(evidence.target, proposal.target)) return null
  return { adjudication: { kind: 'verdict', verdict: evidence.verdict }, llmCallId: stored.llmCallId }
}

function settle(deps: MatchDeps, proposal: Proposal, answered: AdjudicatedPair | null, stored: Match | undefined): Settled {
  const adjudicated = answered?.adjudication.kind === 'verdict' ? answered : (storedAnswer(deps, proposal, stored) ?? answered)
  const outcome = resolveOutcome(proposal, adjudicated?.adjudication ?? null, deps.minAutoConfidence)
  const verdict = proposal.needsAdjudication && adjudicated?.adjudication.kind === 'verdict' ? adjudicated.adjudication.verdict : null
  const evidence = { schema_version: 1, rule: proposal.rule, source: proposal.source, target: proposal.target, verdict, decided_on: null }
  return {
    proposal,
    outcome,
    paidMicrousd: answered?.costMicrousd ?? 0,
    row: {
      sourceProductId: proposal.sourceId,
      targetProductId: proposal.targetId,
      ...outcome,
      packRatioBps: proposal.packRatioBps,
      evidence: serializeJsonColumn(matchEvidenceSchema, evidence, 'matches.evidence'),
      llmCallId: verdict === null ? null : (adjudicated?.llmCallId ?? null),
      algorithmVersion: deps.version,
    },
  }
}

async function adjudicate(work: Work, proposals: readonly Proposal[], byId: ReadonlyMap<number, Product>): Promise<ReadonlyMap<Proposal, AdjudicatedPair>> {
  const { deps, context, run } = work
  const pairs = proposals.flatMap((proposal) => {
    const [source, target] = [byId.get(proposal.sourceId), byId.get(proposal.targetId)]
    return proposal.needsAdjudication && source !== undefined && target !== undefined ? [{ proposal, source, target }] : []
  })
  if (deps.adjudicator === null || pairs.length === 0) return new Map()
  const answers = await deps.adjudicator(pairs, { runId: run.id, startedAt: work.startedAt, signal: context.signal, onProgress: context.reportProgress })
  // An adjudicator that answers fewer pairs than it was given has failed on the rest; that is not the same as having none.
  return new Map(pairs.map((pair, index) => [pair.proposal, answers[index] ?? NO_ANSWER]))
}

type Written = Readonly<{ written: number; superseded: number; flagged: number }>
const NOTHING_WRITTEN: Written = { written: 0, superseded: 0, flagged: 0 }

/** Carries out the plan and counts what was really written: a row a person decided while the run worked is refused by the statement itself. */
function write(work: Work, plan: WritePlan): Written {
  const { deps, context } = work
  const steps = [
    ...plan.toWrite.map((row) => ({ kind: 'write', row }) as const),
    ...plan.toSupersede.map((match) => ({ kind: 'supersede', match }) as const),
    ...plan.toRecheck.map((match) => ({ kind: 'recheck', match }) as const),
  ]
  return batchesOf(steps, deps.writeBatchSize).reduce<Written>((total, batch) => {
    // A cancel takes effect between batches. Once the signal is aborted the job is no longer ours: write nothing more.
    context.checkpoint()
    if (context.signal.aborted) throw new StageInterrupt('lost')
    return writeTransaction(deps.db, (tx) => {
      const repository = createMatchRepository(tx)
      return batch.reduce<Written>((sum, step) => {
        if (step.kind === 'write') return { ...sum, written: sum.written + Number(repository.writeProposed(step.row, deps.now())) }
        if (step.kind === 'supersede') return { ...sum, superseded: sum.superseded + Number(repository.supersede(step.match.id, step.match.updatedAt, deps.now())) }
        return { ...sum, flagged: sum.flagged + Number(repository.flagRecheck(step.match.id, step.match.updatedAt, deps.now())) }
      }, total)
    })
  }, NOTHING_WRITTEN)
}

/**
 * What the run counted. `all` is every pair the rules produced; `settled` leaves
 * out the pairs a person decided, which are counted once, as decisions kept:
 * what the run would have made of them is of no use to anyone.
 */
function statsOf(all: readonly Settled[], settled: readonly Settled[], plan: WritePlan, done: Written): Stats {
  const ofType = (type: string) => countWhere(settled, ({ outcome }) => outcome.matchType === type && outcome.status !== 'auto_rejected')
  const ofStatus = (status: string) => countWhere(settled, ({ outcome }) => outcome.status === status)
  const reasons = [...new Set(settled.flatMap(({ outcome }) => (outcome.reviewReason === null ? [] : [outcome.reviewReason])))].sort()
  return {
    pairs: all.length,
    pairs_written: done.written,
    pairs_unchanged: plan.unchanged,
    // A pair decided while the run worked was planned as a write and refused: it counts as a decision kept.
    decisions_kept: plan.decisionsKept + (plan.toWrite.length - done.written),
    superseded: done.superseded,
    to_recheck: done.flagged,
    match_exact: ofType('exact'),
    match_equivalent: ofType('equivalent'),
    match_comparable: ofType('comparable'),
    match_undetermined: ofType('undetermined'),
    auto_accepted: ofStatus('auto_accepted'),
    auto_rejected: ofStatus('auto_rejected'),
    to_review: ofStatus('needs_review'),
    sent_to_adjudicator: countWhere(settled, ({ proposal }) => proposal.needsAdjudication),
    adjudicated: countWhere(settled, ({ outcome }) => outcome.method === 'llm'),
    // A pair decided while the run worked was paid for all the same.
    adjudication_cost_cents: Math.ceil(all.reduce((sum, { paidMicrousd }) => sum + paidMicrousd, 0) / MICROUSD_PER_CENT),
    ...Object.fromEntries(reasons.map((reason) => [`review_${reason}`, countWhere(settled, ({ outcome }) => outcome.reviewReason === reason)])),
  }
}

/**
 * Compared products with no known brand. The rules pair such a product by barcode
 * only (R2 needs the brand as well as the model number): it is not known to be
 * our brand, nor to be another.
 */
const withoutBrand = (candidates: readonly MatchCandidate[]): number => countWhere(candidates, (candidate) => isBlockable(candidate) && candidate.brand === null)

const addStats = (left: Stats, right: Stats): Stats =>
  Object.fromEntries([...new Set([...Object.keys(left), ...Object.keys(right)])].map((key) => [key, (left[key] ?? 0) + (right[key] ?? 0)]))

async function matchCompetitor(work: Work, competitor: Retailer): Promise<Stats> {
  const { deps, context, run, self } = work
  const products = createProductNormalizationRepository(deps.db)
  const [ours, theirs] = [products.findForMatching(self.id, run.categoryId), products.findForMatching(competitor.id, run.categoryId)]
  context.checkpoint()
  const [sources, targets] = [ours.map(toMatchCandidate), theirs.map(toMatchCandidate)]
  const proposals = proposeMatches(sources, targets, deps.settings)
  const byId = new Map([...ours, ...theirs].map((product) => [product.id, product]))
  const keyOf = (pair: Readonly<{ sourceId: number; targetId: number }>): string => `${pair.sourceId}:${pair.targetId}`
  const decidedIn = (matches: readonly Match[]): ReadonlySet<string> => new Set(matches.filter(isDecided).map((match) => keyOf({ sourceId: match.sourceProductId, targetId: match.targetProductId })))
  // A pair a person decided is not asked about: the answer could never be stored, and the call would be paid for.
  const decidedBefore = decidedIn(createMatchRepository(deps.db).findBetween(self.id, competitor.id))
  const answers = await adjudicate(
    work,
    proposals.filter((proposal) => !decidedBefore.has(keyOf(proposal))),
    byId,
  )
  context.checkpoint()
  // Read again: the adjudicator may have taken minutes, and a person may have decided a pair meanwhile.
  const existing = createMatchRepository(deps.db).findBetween(self.id, competitor.id)
  const stored = new Map(existing.map((match) => [`${match.sourceProductId}:${match.targetProductId}`, match]))
  const decided = decidedIn(existing)
  const settled = proposals.map((proposal) => settle(deps, proposal, answers.get(proposal) ?? null, stored.get(keyOf(proposal))))
  const evaluated = new Map<number, EvaluatedProduct>([...sources, ...targets].map((candidate) => [candidate.id, { isActive: candidate.isActive, evidence: evidenceOf(candidate) }]))
  const plan = planWrites(
    settled.map(({ row }) => row),
    existing,
    evaluated,
  )
  const done = write(work, plan)
  const undecided = settled.filter(({ proposal }) => !decided.has(keyOf(proposal)))
  const noBrand = withoutBrand([...sources, ...targets])
  // Said only when there is one, so that a run with nothing to look at stays quiet.
  const gaps: Stats = noBrand === 0 ? {} : { no_brand: noBrand }
  const stats = { our_products: countWhere(sources, isMatchable), their_products: countWhere(targets, isMatchable), ...statsOf(settled, undecided, plan, done), ...gaps }
  deps.log.info('match_done', { self: self.slug, competitor: competitor.slug, version: deps.version, ...stats })
  return stats
}

function conclude(stats: Stats): StageResult {
  const gaveUp = Object.entries(stats).reduce((sum, [key, count]) => (GAVE_UP.has(key.replace(/^review_/, '')) ? sum + count : sum), 0)
  if (gaveUp === 0) return { status: 'succeeded', stats }
  return {
    status: 'partial',
    stats,
    errorCode: 'adjudication_incomplete',
    errorDetail: `${gaveUp} of ${stats.sent_to_adjudicator ?? 0} pairs that the rules could not settle were not adjudicated and wait on the Matches page. Run the match step again to retry them (npm run pipeline:rematch)`,
  }
}

/** The retailers of the run's plan: ours, and each competitor. */
function retailersOf(db: Db, run: PipelineRun): Readonly<{ self: Retailer | null; competitors: readonly Retailer[] }> {
  const repository = createRetailerRepository(db)
  const ids = [...new Set(run.config.plan.flatMap((step) => (step.retailerId === null ? [] : [step.retailerId])))]
  const retailers = ids.flatMap((id) => repository.findById(id) ?? [])
  return { self: retailers.find((retailer) => retailer.role === 'self') ?? null, competitors: retailers.filter((retailer) => retailer.role === 'competitor') }
}

export function createMatchStage(deps: MatchDeps): StageHandler {
  return async (context) => {
    const run = createPipelineRunRepository(deps.db).findById(context.job.pipelineRunId)
    if (run === null) return failed('bad_job', 'The job names no run')
    const startedAt = deps.now()
    const { self, competitors } = retailersOf(deps.db, run)
    // With one side missing there is nothing to pair. That is not a failure: the run may cover a single retailer.
    if (self === null || competitors.length === 0) {
      deps.log.warn('match_skipped', { run: run.id, note: 'the run does not cover both our own retailer and a competitor' })
      return { status: 'succeeded', stats: { pairs: 0 } }
    }
    // One competitor at a time: each one's writes are finished before the next is read.
    const stats = await competitors.reduce<Promise<Stats>>(
      async (soFar, competitor) => addStats(await soFar, await matchCompetitor({ deps, context, run, self, startedAt }, competitor)),
      Promise.resolve({}),
    )
    return conclude(stats)
  }
}
