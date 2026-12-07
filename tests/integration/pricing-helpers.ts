import { eq } from 'drizzle-orm'
import { DEFAULTS } from '@/config/defaults'
import type { Availability, PriceStatus } from '@/core/prices/price-fact'
import { parseJsonColumn } from '@/db/json-columns'
import { comparisonDetailsSchema, constraintsAppliedSchema, type RunKpis } from '@/db/pricing-json'
import { createComparisonRepository, type Comparison } from '@/db/repositories/comparisons'
import { createJobRepository, type Job } from '@/db/repositories/jobs'
import type { Match } from '@/db/repositories/matches'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { createPriceObservationRepository, type PriceObservation } from '@/db/repositories/price-observations'
import { createProductCostRepository, type ProductCost } from '@/db/repositories/product-costs'
import type { Product } from '@/db/repositories/products'
import { createRecommendationRepository, type Recommendation } from '@/db/repositories/recommendations'
import type { Retailer } from '@/db/repositories/retailers'
import { createSnapshotRepository } from '@/db/repositories/snapshots'
import { jobs, matches, products } from '@/db/schema'
import { silentLogger } from '@/lib/logger'
import { createCompareStage, type CompareDeps } from '@/pipeline/stages/compare'
import { createRecommendStage } from '@/pipeline/stages/recommend'
import { createSimulateCostsStage, type SimulateCostsDeps } from '@/pipeline/stages/simulate-costs'
import type { StageHandler, StageResult } from '@/pipeline/stage'
import type { ContextOptions, StageHarness } from './stage-helpers'
import { createMatchBench } from './match-helpers'
import { STORE_ID } from './stage-helpers'

/** Plants products, prices, matches and costs directly, and runs the three stages after matching without a worker. */

export const TEST_SEED = 20_261_124
const HOUR_MS = 60 * 60 * 1000
export const DAY_MS = 24 * HOUR_MS

export type ProductSpec = Readonly<{ title?: string; pack?: number | null; inScope?: boolean | null; status?: Product['status']; sellerType?: Product['sellerType']; isSimulated?: boolean }>

export type PriceSpec = Readonly<{
  /** What a shopper pays, in cents. Left out with a status that is not `ok`. */
  cents?: number
  regularCents?: number | null
  isPromo?: boolean
  status?: PriceStatus
  availability?: Availability
  /** The store the reading names. By default the retailer's own. */
  storeId?: string | null
  /** When it was read. By default one hour before the bench's clock. */
  at?: number
  pageKind?: PriceObservation['pageKind']
  /** The run that recorded it. By default the bench's run. */
  runId?: number | null
}>

export type PairSpec = Readonly<{ type?: Match['matchType']; status?: Match['status']; confidence?: number; needsRecheck?: boolean }>

export function createPricingBench(harness: StageHarness) {
  const { db } = harness.database
  const base = createMatchBench(harness)
  let planted = 0
  const runId = (): number => base.jobOf('compare').pipelineRunId

  const product = (retailer: Retailer, spec: ProductSpec): Product => {
    planted += 1
    const made = retailer.id === harness.lowes.id ? base.ours({ title: spec.title ?? `Our battery ${planted}` }) : base.theirs({ title: spec.title ?? `Their battery ${planted}` })
    const values = {
      packCount: spec.pack === undefined ? 4 : spec.pack,
      inScope: spec.inScope === undefined ? true : spec.inScope,
      status: spec.status ?? 'active',
      sellerType: spec.sellerType ?? 'first_party',
      isSimulated: spec.isSimulated ?? retailer.id === harness.lowes.id,
    }
    db.update(products).set(values).where(eq(products.id, made.id)).run()
    return { ...made, ...values }
  }

  const price = (target: Product, spec: PriceSpec = {}): PriceObservation => {
    planted += 1
    const retailer = target.retailerId === harness.lowes.id ? harness.lowes : harness.homeDepot
    const observedAt = spec.at ?? harness.now() - HOUR_MS
    const status = spec.status ?? 'ok'
    const snapshot = createSnapshotRepository(db).insertOrGet({
      retailerId: retailer.id,
      kind: spec.pageKind ?? 'listing',
      url: `test://reading/${planted}`,
      path: `test/${planted}.json`,
      contentHash: `hash-${planted}`,
      byteSize: 1,
      storeIdSeen: null,
      capturedAt: observedAt,
      captureMode: retailer.acquireMode,
    })
    return createPriceObservationRepository(db).insert({
      productId: target.id,
      snapshotId: snapshot.id,
      extractorVersion: 1,
      jobId: null,
      pipelineRunId: spec.runId === undefined ? runId() : spec.runId,
      observedAt,
      pageKind: spec.pageKind ?? 'listing',
      price: {
        priceStatus: status,
        priceCents: status === 'ok' ? (spec.cents ?? 1_000) : null,
        regularPriceCents: spec.regularCents ?? null,
        isPromo: spec.isPromo ?? false,
        promoText: null,
        availability: spec.availability ?? 'in_stock',
      },
      storeId: spec.storeId === undefined ? (retailer.id === harness.homeDepot.id ? STORE_ID : null) : spec.storeId,
      zipCode: null,
    })
  }

  const pair = (source: Product, target: Product, spec: PairSpec = {}): number =>
    db
      .insert(matches)
      .values({
        sourceProductId: source.id,
        targetProductId: target.id,
        matchType: spec.type ?? 'exact',
        confidence: spec.confidence ?? 0.95,
        method: 'attributes',
        packRatioBps: null,
        evidence: '{}',
        algorithmVersion: 1,
        status: spec.status ?? 'auto_accepted',
        needsRecheck: spec.needsRecheck ?? false,
        createdAt: harness.now(),
        updatedAt: harness.now(),
      })
      .returning({ id: matches.id })
      .get().id

  const costDeps = (overrides: Partial<SimulateCostsDeps> = {}): SimulateCostsDeps => ({
    db,
    dataDir: harness.dataDir,
    seed: TEST_SEED,
    settings: DEFAULTS.simulation,
    maxFileBytes: DEFAULTS.simulation.maxFileBytes,
    maxFileRows: DEFAULTS.simulation.maxFileRows,
    now: harness.now,
    log: silentLogger,
    ...overrides,
  })
  const compareDeps = (overrides: Partial<CompareDeps> = {}): CompareDeps => ({
    db,
    settings: {
      maxAgeMs: DEFAULTS.freshness.maxAgeMs,
      maxPairGapMs: DEFAULTS.freshness.maxPairGapMs,
      parityBps: DEFAULTS.compare.parityBps,
      packRatioBps: DEFAULTS.pricing.packRatioBps,
      outlier: DEFAULTS.compare.outlier,
    },
    now: harness.now,
    log: silentLogger,
    ...overrides,
  })

  /** Ends a job as the worker would have, without running it. */
  const endJob = (job: Job, status: Job['status'], errorCode: string | null = null): void => void db.update(jobs).set({ status, errorCode }).where(eq(jobs.id, job.id)).run()
  /** Runs a stage on a job and leaves the job as the worker would: ended the way the stage said. */
  const work = async (stage: StageHandler, job: Job, options?: ContextOptions): Promise<StageResult> => {
    const result = await stage(harness.context(job, options))
    endJob(job, result.status, result.errorCode ?? null)
    return result
  }

  return {
    categoryId: base.categoryId,
    runId,
    jobOf: base.jobOf,
    /** Queues a step of the run once more, after every job it has: what comparing an ended run again does. */
    queueAgain: (stage: Job['stage']): Job => createJobRepository(db).enqueue({ pipelineRunId: runId(), stage, retailerId: null, planIndex: 0 }, harness.now()),
    endJob,
    /** Runs the real normalizer over every product, which sets scope, pack size and attributes from the titles. */
    normalize: base.normalize,
    /** One of our products: in scope, sold, a pack of four unless said otherwise. */
    ours: (spec: ProductSpec = {}) => product(harness.lowes, spec),
    theirs: (spec: ProductSpec = {}) => product(harness.homeDepot, spec),
    price,
    pair,
    /** A cost row as the cost file would load it. */
    cost: (target: Product, unitCostCents: number, weeklyUnits = 10): void =>
      void createProductCostRepository(db).write({ productId: target.id, unitCostCents, weeklyUnits, seed: TEST_SEED, basisPriceCents: unitCostCents * 2, generatedAt: harness.now() }),
    costDeps,
    compareDeps,
    simulateCosts: (overrides: Partial<SimulateCostsDeps> = {}, job?: Job, options?: ContextOptions) => work(createSimulateCostsStage(costDeps(overrides)), job ?? base.jobOf('simulate_costs'), options),
    compare: (overrides: Partial<CompareDeps> = {}, job?: Job, options?: ContextOptions) => work(createCompareStage(compareDeps(overrides)), job ?? base.jobOf('compare'), options),
    recommend: (job?: Job, options?: ContextOptions) => work(createRecommendStage({ db, now: harness.now, log: silentLogger }), job ?? base.jobOf('recommend'), options),
    costs: (): readonly ProductCost[] => createProductCostRepository(db).findByRetailer(harness.lowes.id),
    comparisons: (): readonly Comparison[] => createComparisonRepository(db).findByRun(runId()),
    comparisonOf: (source: Product): Comparison | undefined => createComparisonRepository(db).findByRun(runId()).find((row) => row.sourceProductId === source.id),
    detailsOf: (row: Comparison) => parseJsonColumn(comparisonDetailsSchema, row.details ?? '', 'comparisons.details'),
    recommendations: (): readonly Recommendation[] => createRecommendationRepository(db).findByRun(runId()),
    recommendationOf: (target: Product, strategyConfigId: number): Recommendation | undefined =>
      createRecommendationRepository(db)
        .findByRun(runId())
        .find((row) => row.productId === target.id && row.strategyConfigId === strategyConfigId),
    constraintsOf: (row: Recommendation) => parseJsonColumn(constraintsAppliedSchema, row.constraintsApplied, 'price_recommendations.constraints_applied'),
    kpis: (): RunKpis | null => createPipelineRunRepository(db).findKpis(runId()),
  }
}

export type PricingBench = ReturnType<typeof createPricingBench>
