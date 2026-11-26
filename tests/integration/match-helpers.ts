import { eq } from 'drizzle-orm'
import { DEFAULTS } from '@/config/defaults'
import { MATCH_ALGORITHM_VERSION } from '@/core/match/types'
import { normalizeProduct } from '@/core/normalize/normalize'
import { NORMALIZER_VERSION } from '@/core/normalize/version'
import { matchEvidenceSchema, parseJsonColumn, type MatchEvidence } from '@/db/json-columns'
import { reviewMatch, type ReviewInput } from '@/db/match-review'
import { loadMatchList } from '@/db/queries/match-list'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createMatchRepository, type Match } from '@/db/repositories/matches'
import { createProductRepository, type Product } from '@/db/repositories/products'
import type { Job } from '@/db/repositories/jobs'
import type { Retailer } from '@/db/repositories/retailers'
import { startRun } from '@/db/run-control'
import { llmCalls, matches, products } from '@/db/schema'
import { silentLogger } from '@/lib/logger'
import { createMatchStage, type MatchDeps } from '@/pipeline/stages/match'
import { createNormalizeStage } from '@/pipeline/stages/normalize'
import type { StageHarness } from './stage-helpers'

/** Plants products for both retailers, normalizes them with the real normalizer, and runs the match stage. */

export type Planted = Readonly<{ title: string; brand?: string | null; model?: string | null; upc?: string | null }>

export function createMatchBench(harness: StageHarness) {
  const { db } = harness.database
  const categoryId = createCategoryRepository(db).findBySlug('batteries')?.id ?? 0
  const repository = createProductRepository(db)
  let planted = 0
  let runId: number | null = null
  /** One run for the whole test: its jobs are fetched or added as needed. */
  const jobOf = (stage: Job['stage'], retailer?: Retailer): Job => {
    runId ??= startRun(db, 'batteries', harness.now()).id
    return harness.jobOf(runId, stage, retailer)
  }

  const plant = (retailer: Retailer, item: Planted): Product => {
    planted += 1
    const externalId = `${retailer.slug === 'lowes' ? 'SIM-' : ''}${100_000 + planted}`
    const product = repository.upsertFromListing(
      { retailerId: retailer.id, categoryId },
      { externalId, title: item.title, url: `https://example.invalid/p/${externalId}`, brandRaw: item.brand === undefined ? 'Energizer' : item.brand, modelRaw: item.model ?? null, imageUrl: null, rating: null, reviewCount: null },
      harness.now(),
    )
    if (item.upc !== undefined) db.update(products).set({ upc: item.upc }).where(eq(products.id, product.id)).run()
    return product
  }

  const normalize = async (): Promise<void> => {
    const stage = createNormalizeStage({
      db,
      version: NORMALIZER_VERSION,
      normalize: normalizeProduct,
      writeBatchSize: DEFAULTS.normalize.writeBatchSize,
      minCompleteBps: 0,
      reportLimit: DEFAULTS.normalize.reportLimit,
      now: harness.now,
      log: silentLogger,
    })
    for (const retailer of [harness.lowes, harness.homeDepot]) await stage(harness.context(jobOf('normalize', retailer)))
  }

  const deps = (overrides: Partial<MatchDeps> = {}): MatchDeps => ({
    db,
    version: MATCH_ALGORITHM_VERSION,
    settings: { confidence: DEFAULTS.match.confidence, comparableFanOut: DEFAULTS.match.comparableFanOut },
    minAutoConfidence: DEFAULTS.match.minAutoConfidence,
    adjudicator: null,
    writeBatchSize: DEFAULTS.match.writeBatchSize,
    now: harness.now,
    log: silentLogger,
    ...overrides,
  })

  return {
    categoryId,
    jobOf,
    ours: (item: Planted) => plant(harness.lowes, item),
    theirs: (item: Planted) => plant(harness.homeDepot, item),
    normalize,
    deps,
    /** Normalizes both retailers, then matches. */
    match: async (overrides: Partial<MatchDeps> = {}) => {
      await normalize()
      return createMatchStage(deps(overrides))(harness.context(jobOf('match')))
    },
    /** Changes what was collected for a product, as a later collection would. */
    retitle: (product: Product, title: string): void => void db.update(products).set({ title }).where(eq(products.id, product.id)).run(),
    setProduct: (product: Product, values: Partial<Product>): void => void db.update(products).set(values).where(eq(products.id, product.id)).run(),
    all: (): readonly Match[] => db.select().from(matches).orderBy(matches.id).all(),
    pair: (source: Product, target: Product): Match | null =>
      createMatchRepository(db)
        .findBetween(harness.lowes.id, harness.homeDepot.id)
        .find((match) => match.sourceProductId === source.id && match.targetProductId === target.id) ?? null,
    evidenceOf: (match: Match): MatchEvidence => parseJsonColumn(matchEvidenceSchema, match.evidence, 'matches.evidence'),
    /** What the Matches page would send for a decision on this pair now: the stamp and the values it shows. */
    reviewInput: (match: Match, decision: ReviewInput['decision'], extras: Partial<ReviewInput> = {}): ReviewInput => {
      const [row] = loadMatchList(db, { view: 'all', matchId: match.id }, 1).rows
      return { matchId: match.id, seenUpdatedAt: row.updatedAt, seenBasis: row.basisKey, decision, note: null, ...extras }
    },
    /** Decides a pair as a person on the Matches page would. */
    review: (match: Match, decision: ReviewInput['decision'], extras: Partial<ReviewInput> = {}): Match => {
      const [row] = loadMatchList(db, { view: 'all', matchId: match.id }, 1).rows
      return reviewMatch(db, { matchId: match.id, seenUpdatedAt: row.updatedAt, seenBasis: row.basisKey, decision, note: null, ...extras }, harness.now())
    },
    /** A stored adjudicator call for a match to point at. */
    llmCall: (hash: string): number =>
      db
        .insert(llmCalls)
        .values({ purpose: 'match_adjudication', model: 'test-model', promptVersion: '1', inputHash: hash, request: '{}', status: 'succeeded', createdAt: harness.now() })
        .returning({ id: llmCalls.id })
        .get().id,
  }
}

export type MatchBench = ReturnType<typeof createMatchBench>
