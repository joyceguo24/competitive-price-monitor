import { brandHasLines } from '@/core/normalize/brands'
import type { NormalizedProduct, NormalizeInput } from '@/core/normalize/types'
import { type Db, writeTransaction } from '@/db/connection'
import { rawAttributesSchema, readJsonColumn } from '@/db/json-columns'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import {
  createProductNormalizationRepository,
  isSameNormalization,
  toStoredNormalization,
  type StoredNormalization,
} from '@/db/repositories/product-normalization'
import type { Product } from '@/db/repositories/products'
import { createRetailerRepository, type Retailer } from '@/db/repositories/retailers'
import type { Logger } from '@/lib/logger'
import { StageInterrupt, type StageContext, type StageHandler, type StageResult } from '../stage'

/**
 * Gives every product of one retailer its typed attribute record and its
 * scope (design doc 6). The work is offline: it reads the stored title, brand,
 * model and specification table, and calls nothing.
 *
 * Every product is normalized on every run and only the ones whose result
 * differs from what is on file are written. So a second run writes nothing, a
 * new normalizer version rewrites what it changes, and a product whose
 * specification table arrived since the last run is picked up by itself.
 */

export type NormalizeDeps = Readonly<{
  db: Db
  /** The normalizer and its version (`src/core/normalize`). Passed in so a test can stand in a new version. */
  version: number
  normalize: (input: NormalizeInput) => NormalizedProduct
  writeBatchSize: number
  minCompleteBps: number
  reportLimit: number
  now: () => number
  log: Logger
}>

type Work = Readonly<{ deps: NormalizeDeps; context: StageContext; retailer: Retailer; categoryId: number }>
type Outcome = Readonly<{
  product: Product
  result: NormalizedProduct
  stored: StoredNormalization
  /** The stored details could not be read, so the product was normalized from its title, brand and model alone. */
  hasUnreadableDetails: boolean
}>

const BPS = 10_000
const failed = (errorCode: string, errorDetail: string): StageResult => ({ status: 'failed', errorCode, errorDetail })

type RawAttributes = ReturnType<typeof rawAttributesSchema.parse>

const inputOf = (product: Product, raw: RawAttributes | null): NormalizeInput => ({
  title: product.title,
  brandRaw: product.brandRaw,
  modelRaw: product.modelRaw,
  specifications: raw?.specifications ?? null,
  packQuantity: raw?.pack_quantity ?? null,
})

function normalizeOne(deps: NormalizeDeps, product: Product): Outcome {
  // One unreadable row must not stop every other product from being normalized: it is counted and read without its details.
  const raw = product.rawAttributes === null ? null : readJsonColumn(rawAttributesSchema, product.rawAttributes)
  const result = deps.normalize(inputOf(product, raw))
  const stored = toStoredNormalization({
    attributes: result.attributes,
    attributesVersion: deps.version,
    attributesComplete: result.attributesComplete,
    brandNorm: result.brandNorm,
    modelNorm: result.modelNorm,
    packCount: result.packCount,
    inScope: result.inScope,
    scopeReason: result.scopeReason,
  })
  return { product, result, stored, hasUnreadableDetails: product.rawAttributes !== null && raw === null }
}

const batchesOf = <T>(items: readonly T[], size: number): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size))

function writeChanged(work: Work, changed: readonly Outcome[]): void {
  const { deps, context } = work
  for (const [index, batch] of batchesOf(changed, deps.writeBatchSize).entries()) {
    // A cancel takes effect between batches. Once the signal is aborted the job is no longer ours: write nothing more.
    context.checkpoint()
    if (context.signal.aborted) throw new StageInterrupt('lost')
    writeTransaction(deps.db, (tx) => {
      const repository = createProductNormalizationRepository(tx)
      for (const outcome of batch) repository.apply(outcome.product.id, outcome.stored, deps.now())
    })
    context.reportProgress(Math.min((index + 1) * deps.writeBatchSize, changed.length), changed.length)
  }
}

const countWhere = <T>(items: readonly T[], test: (item: T) => boolean): number => items.filter(test).length

function statsOf(outcomes: readonly Outcome[], written: number): Readonly<Record<string, number>> {
  const inScope = outcomes.filter((outcome) => outcome.result.inScope)
  const outOfScope = outcomes.filter((outcome) => !outcome.result.inScope)
  const reasons = [...new Set(outOfScope.map((outcome) => outcome.result.scopeReason ?? 'unknown'))].sort()
  const complete = countWhere(inScope, (outcome) => outcome.result.attributesComplete)
  const unreadable = countWhere(outcomes, (outcome) => outcome.hasUnreadableDetails)
  return {
    products: outcomes.length,
    written,
    unchanged: outcomes.length - written,
    in_scope: inScope.length,
    out_of_scope: outOfScope.length,
    ...Object.fromEntries(reasons.map((reason) => [`out_${reason}`, countWhere(outOfScope, (outcome) => outcome.result.scopeReason === reason)])),
    complete,
    incomplete: inScope.length - complete,
    conflicts: countWhere(inScope, (outcome) => outcome.result.attributes.attribute_conflict),
    assumed_single: countWhere(inScope, (outcome) => outcome.result.attributes.pack_count.source === 'assumed_single'),
    unknown_brands: unknownBrandsOf(inScope).length,
    unknown_lines: countWhere(inScope, ({ result }) => brandHasLines(result.brandNorm) && result.attributes.product_line.value === null),
    ...(unreadable === 0 ? {} : { unreadable_details: unreadable }),
  }
}

/** Brands of in-scope products that the dictionary lacks, and in-scope products with no brand at all (named ""). */
const unknownBrandsOf = (inScope: readonly Outcome[]): readonly string[] =>
  [...new Set(inScope.filter(({ result }) => !result.attributes.brand.is_known).map(({ result }) => result.brandNorm ?? ''))].sort()

function conclude(work: Work, outcomes: readonly Outcome[], written: number): StageResult {
  const { deps, retailer } = work
  const stats = statsOf(outcomes, written)
  const inScope = outcomes.filter((outcome) => outcome.result.inScope)
  const incomplete = inScope.filter((outcome) => !outcome.result.attributesComplete)
  deps.log.info('normalize_done', { retailer: retailer.slug, version: deps.version, ...stats })
  const unreadable = outcomes.filter((outcome) => outcome.hasUnreadableDetails)
  if (incomplete.length > 0 || unreadable.length > 0 || (stats.unknown_brands ?? 0) > 0) {
    deps.log.warn('normalize_report', {
      retailer: retailer.slug,
      unreadable_details: unreadable
        .slice(0, deps.reportLimit)
        .map((outcome) => outcome.product.externalId)
        .join(', '),
      unknown_brands: unknownBrandsOf(inScope).slice(0, deps.reportLimit).join(', '),
      incomplete_products: incomplete
        .slice(0, deps.reportLimit)
        .map((outcome) => outcome.product.externalId)
        .join(', '),
    })
  }
  // With nothing in scope there is nothing incomplete.
  const completeBps = inScope.length === 0 ? BPS : Math.floor(((inScope.length - incomplete.length) * BPS) / inScope.length)
  if (completeBps >= deps.minCompleteBps) return { status: 'succeeded', stats }
  return {
    status: 'partial',
    stats,
    errorCode: 'attributes_incomplete',
    errorDetail: `${incomplete.length} of ${inScope.length} in-scope ${retailer.name} products lack a size, chemistry or pack count and cannot be matched. The Products page lists them under "Missing an attribute"`,
  }
}

function normalizeRetailer(work: Work): StageResult {
  const { deps, context, retailer, categoryId } = work
  const products = createProductNormalizationRepository(deps.db).findForNormalizing(retailer.id, categoryId)
  context.checkpoint()
  const outcomes = products.map((product) => normalizeOne(deps, product))
  const changed = outcomes.filter((outcome) => !isSameNormalization(outcome.product, outcome.stored))
  writeChanged(work, changed)
  return conclude(work, outcomes, changed.length)
}

export function createNormalizeStage(deps: NormalizeDeps): StageHandler {
  return async (context) => {
    const { job } = context
    const retailer = job.retailerId === null ? null : createRetailerRepository(deps.db).findById(job.retailerId)
    const run = createPipelineRunRepository(deps.db).findById(job.pipelineRunId)
    if (retailer === null || run === null) return failed('bad_job', 'The job names no retailer or run')
    return normalizeRetailer({ deps, context, retailer, categoryId: run.categoryId })
  }
}
