import { referencePriceCents } from '@/core/compare/observation'
import type { ObservationView } from '@/core/compare/types'
import { COST_FILE_HEADER, costFileLines, parseCostFile, type CostFileResult, type CostFileRow } from '@/core/costs/cost-file'
import { simulateCost, type SimulationSettings } from '@/core/costs/simulate'
import { type Db, writeTransaction } from '@/db/connection'
import { findPricedProducts, findSelfObservations, type PricedProduct } from '@/db/queries/pricing-inputs'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { createProductCostRepository, type CostWriteOutcome, type ProductCost } from '@/db/repositories/product-costs'
import { createProductRepository } from '@/db/repositories/products'
import type { Logger } from '@/lib/logger'
import type { StageHandler, StageResult } from '../stage'
import { costFilePath, readCostFileText, writeCostFile, type CostFileText } from './cost-file-io'
import { asOfRun, assertStillOurs, failed, retailersOf } from './run-scope'

/**
 * Simulated cost and weekly volume for our products (design doc 11). Nothing
 * here is real data: Phase 0 has no cost feed, so each product gets a made-up
 * cost once, from its first observed price, and keeps it.
 *
 * The cost file is the copy a person may edit. This stage adds a line for
 * every priced product the file does not have yet, and never rewrites a line
 * that is there. Then it loads the whole file into `product_costs`, so a hand
 * edit takes effect on the next run and loading twice changes nothing.
 */

export type SimulateCostsDeps = Readonly<{
  db: Db
  /** The cost file lives in `simulated/` under it. */
  dataDir: string
  /** The global seed: with a product's item number, the whole source of its numbers. */
  seed: number
  settings: SimulationSettings
  maxFileBytes: number
  maxFileRows: number
  now: () => number
  log: Logger
}>

type Additions = Readonly<{ generated: readonly CostFileRow[]; restored: readonly CostFileRow[]; withoutPrice: number }>

const MAX_PROBLEMS_NAMED = 5
const NO_ROWS: CostFileResult = { ok: true, rows: [] }

/** The first usable price a product ever had: its regular price if that first one was a promotion. */
function firstPriceCents(observations: readonly ObservationView[]): number | null {
  const first = observations.filter((observation) => observation.priceStatus === 'ok' && (observation.priceCents ?? 0) > 0).sort((left, right) => left.observedAt - right.observedAt || left.id - right.id)[0]
  return first === undefined ? null : referencePriceCents(first)
}

type Addition = Readonly<{ kind: 'restored' | 'generated'; row: CostFileRow }> | Readonly<{ kind: 'without_price' }>

/** The line for one product the file lacks: its row in the table as it was, or else a new draw from its first price. */
function additionFor(deps: SimulateCostsDeps, product: PricedProduct, kept: ProductCost | undefined, observations: readonly ObservationView[], generatedAt: number): Addition {
  const naming = { itemNumber: product.externalId, title: product.title }
  if (kept !== undefined) {
    return { kind: 'restored', row: { ...naming, basisPriceCents: kept.basisPriceCents, unitCostCents: kept.unitCostCents, weeklyUnits: kept.weeklyUnits, seed: kept.seed, generatedAt: kept.generatedAt } }
  }
  const basisPriceCents = firstPriceCents(observations)
  if (basisPriceCents === null) return { kind: 'without_price' }
  const cost = simulateCost({ externalId: product.externalId, basisPriceCents, performanceTier: product.performanceTier, packCount: product.packCount }, deps.seed, deps.settings)
  return { kind: 'generated', row: { ...naming, basisPriceCents, unitCostCents: cost.unitCostCents, weeklyUnits: cost.weeklyUnits, seed: deps.seed, generatedAt } }
}

/** The lines the file lacks: a product whose row is in the table gets it back as it was; any other gets a new draw. */
function additionsFor(deps: SimulateCostsDeps, missing: readonly PricedProduct[], stored: ReadonlyMap<number, ProductCost>, observations: ReadonlyMap<number, readonly ObservationView[]>): Additions {
  const generatedAt = deps.now()
  const each = missing.map((product) => additionFor(deps, product, stored.get(product.id), observations.get(product.id) ?? [], generatedAt))
  const rowsOf = (kind: 'restored' | 'generated'): readonly CostFileRow[] => each.flatMap((addition) => (addition.kind === kind ? [addition.row] : []))
  return { generated: rowsOf('generated'), restored: rowsOf('restored'), withoutPrice: each.filter((addition) => addition.kind === 'without_price').length }
}

/** The file with the new lines after everything that was there, which stays byte for byte. */
function withAddedLines(existing: string | null, rows: readonly CostFileRow[]): string {
  const kept = existing === null || existing.trim() === '' ? `${COST_FILE_HEADER}\n` : existing.endsWith('\n') ? existing : `${existing}\n`
  return `${kept}${costFileLines(rows)}`
}

type Loaded = Readonly<Record<CostWriteOutcome, number>> & Readonly<{ unknownItems: number }>

/** Brings the table in line with the file. A line for an item we do not sell is counted and skipped. */
function load(deps: SimulateCostsDeps, rows: readonly CostFileRow[], productIdOf: ReadonlyMap<string, number>): Loaded {
  return writeTransaction(deps.db, (tx) => {
    const costs = createProductCostRepository(tx)
    return rows.reduce<Loaded>(
      (soFar, row) => {
        const productId = productIdOf.get(row.itemNumber)
        if (productId === undefined) return { ...soFar, unknownItems: soFar.unknownItems + 1 }
        const outcome = costs.write({ productId, unitCostCents: row.unitCostCents, weeklyUnits: row.weeklyUnits, seed: row.seed, basisPriceCents: row.basisPriceCents, generatedAt: row.generatedAt })
        return { ...soFar, [outcome]: soFar[outcome] + 1 }
      },
      { inserted: 0, updated: 0, unchanged: 0, unknownItems: 0 },
    )
  })
}

function refusal(filePath: string, result: Extract<CostFileResult, { ok: false }>): StageResult {
  const lines = result.problems.slice(0, MAX_PROBLEMS_NAMED).map((problem) => `line ${problem.line}: ${problem.code}`)
  const where = result.line === null ? '' : ` at line ${result.line}`
  const more = result.problems.length > lines.length ? `, and ${result.problems.length - lines.length} more` : ''
  return failed('cost_file_invalid', `The cost file ${filePath} was not loaded (${result.code}${where})${lines.length === 0 ? '' : `: ${lines.join('; ')}${more}`}. Correct the file, or move it away to have it written afresh, and run the step again`)
}

const PUT_RIGHT = 'Put that right and run the step again'

/** Why the file on disk cannot be used, or null when it can be, or is not there yet. */
function diskRefusal(filePath: string, onDisk: CostFileText, maxBytes: number): StageResult | null {
  if (onDisk.kind === 'not_a_file') return failed('cost_file_not_a_file', `${filePath} is not a plain file, so no cost was read from it. Move it away to have the cost file written afresh, and run the step again`)
  if (onDisk.kind === 'too_large') return failed('cost_file_too_large', `The cost file ${filePath} is ${onDisk.bytes} bytes, above the limit of ${maxBytes}`)
  if (onDisk.kind === 'unreadable') return failed('cost_file_unreadable', `The cost file ${filePath} could not be read (${onDisk.reason}), so nothing was changed. ${PUT_RIGHT}`)
  return null
}

export function createSimulateCostsStage(deps: SimulateCostsDeps): StageHandler {
  return async (context) => {
    const run = createPipelineRunRepository(deps.db).findById(context.job.pipelineRunId)
    if (run === null) return failed('bad_job', 'The job names no run')
    const { self } = retailersOf(deps.db, run)
    // A run of a competitor alone prices nothing of ours. That is not a failure.
    if (self === null) return { status: 'succeeded', stats: { priced_products: 0 } }
    const filePath = costFilePath(deps.dataDir, createCategoryRepository(deps.db).findById(run.categoryId)?.slug ?? '')
    if (filePath === null) return failed('bad_category', `Run ${run.id} has no category a cost file could be named after`)
    const onDisk = readCostFileText(filePath, deps.maxFileBytes)
    const unusable = diskRefusal(filePath, onDisk, deps.maxFileBytes)
    if (unusable !== null) return unusable
    const existing = onDisk.kind === 'text' ? onDisk.text : null
    const onFile = existing === null || existing.trim() === '' ? NO_ROWS : parseCostFile(existing, deps.maxFileRows)
    if (!onFile.ok) return refusal(filePath, onFile)

    const scope = { selfRetailerId: self.id, categoryId: run.categoryId, runId: run.id, asOf: asOfRun(run, deps.now()) }
    const priced = findPricedProducts(deps.db, scope)
    const listed = new Set(onFile.rows.map((row) => row.itemNumber))
    const stored = new Map(createProductCostRepository(deps.db).findByRetailer(self.id).map((cost) => [cost.productId, cost]))
    const additions = additionsFor(deps, priced.filter((product) => !listed.has(product.externalId)), stored, findSelfObservations(deps.db, scope))
    const added = [...additions.restored, ...additions.generated]

    assertStillOurs(context)
    // The file first: a cost is loaded only once its line is on disk.
    const notWritten = added.length > 0 ? writeCostFile(filePath, withAddedLines(existing, added)) : null
    if (notWritten !== null) return failed('cost_file_not_written', `The cost file ${filePath} could not be written (${notWritten}), so no cost was loaded. ${PUT_RIGHT}`)
    const rows = [...onFile.rows, ...added]
    // Whatever its scope today: a product that is priced again later finds its cost on file.
    const sold = createProductRepository(deps.db).findByExternalIds(self.id, rows.map((row) => row.itemNumber))
    const loaded = load(deps, rows, new Map(sold.map((product) => [product.externalId, product.id])))
    const stats = {
      priced_products: priced.length,
      costs_generated: additions.generated.length,
      costs_restored: additions.restored.length,
      costs_loaded: loaded.inserted,
      costs_updated: loaded.updated,
      costs_unchanged: loaded.unchanged,
      without_price: additions.withoutPrice,
      unknown_items: loaded.unknownItems,
    }
    deps.log.info('simulate_costs_done', { run: run.id, seed: deps.seed, ...stats })
    return { status: 'succeeded', stats }
  }
}
