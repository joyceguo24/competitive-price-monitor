import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cents } from '@/core/money/money'
import { applyMigrations, getMigrationStatus, MIGRATIONS_FOLDER } from '@/db/migrations'
import { createFetchTaskRepository } from '@/db/repositories/fetch-tasks'
import { createPriceObservationRepository } from '@/db/repositories/price-observations'
import { createProductRepository } from '@/db/repositories/products'
import { createRetailerRepository } from '@/db/repositories/retailers'
import { createSheetImportRepository, type SheetIssueInput } from '@/db/repositories/sheet-imports'
import { createSnapshotRepository } from '@/db/repositories/snapshots'
import { cancelRun, startRun } from '@/db/run-control'
import { seedDatabase } from '@/db/seed'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const HASH = 'a'.repeat(64)
/** When the test writes, as distinct from the dates its rows carry. */
const WRITTEN_AT = FIXED_NOW + 60_000
const PRICE = { priceStatus: 'ok', priceCents: cents(1698), regularPriceCents: null, isPromo: false, promoText: null, availability: 'in_stock' } as const

let database: TestDatabase
let scratch: string

beforeEach(() => {
  scratch = mkdtempSync(path.join(tmpdir(), 'pricing-agent-imports-'))
})

afterEach(() => {
  database.destroy()
  rmSync(scratch, { recursive: true, force: true })
})

/** The migrations as they were before the price-sheet tables: the state of a database made at P0.3. */
function migrationsBeforeSheets(): string {
  const folder = path.join(scratch, 'drizzle')
  cpSync(MIGRATIONS_FOLDER, folder, { recursive: true })
  const journalFile = path.join(folder, 'meta', '_journal.json')
  const journal = JSON.parse(readFileSync(journalFile, 'utf8'))
  const entries = journal.entries.filter((entry: { tag: string }) => entry.tag < '0002')
  writeFileSync(journalFile, JSON.stringify({ ...journal, entries }))
  return folder
}

const lowesId = (): number => createRetailerRepository(database.db).findBySlug('lowes')?.id ?? 0

function addSnapshot(url = 'import:lowes/week-1.csv', contentHash = HASH) {
  return createSnapshotRepository(database.db).insertOrGet({
    retailerId: lowesId(),
    kind: 'listing',
    url,
    path: `lowes/2026-11/listing-${contentHash}.csv`,
    contentHash,
    byteSize: 10,
    storeIdSeen: null,
    capturedAt: FIXED_NOW,
    captureMode: 'import',
  })
}

const addProduct = (externalId = '1001', seenAt = FIXED_NOW) =>
  createProductRepository(database.db).upsertFromSheet(
    { retailerId: lowesId(), categoryId: null },
    { externalId, title: `Battery ${externalId}`, url: `https://www.lowes.com/pd/${externalId}`, brandRaw: 'Energizer', modelRaw: 'E91', upc: null, isSimulated: false },
    seenAt,
    WRITTEN_AT,
  )

describe('the price-sheet migration', () => {
  it('applies over a database that already holds prices, and keeps every one', () => {
    database = createTestDatabase({ migrate: false })
    applyMigrations(database, migrationsBeforeSheets())
    seedDatabase(database.db, FIXED_NOW)
    const retailer = database.sqlite.prepare("select id from retailers where slug = 'homedepot'").get() as { id: number }
    database.sqlite
      .prepare("insert into products (retailer_id, external_id, url, title, first_seen_at, last_seen_at, created_at, updated_at) values (?, '100', 'https://x.test/p', 'AA', 1, 1, 1, 1)")
      .run(retailer.id)
    database.sqlite
      .prepare("insert into snapshots (retailer_id, kind, url, path, content_hash, byte_size, captured_at, capture_mode) values (?, 'listing', 'u', 'p', ?, 1, 1, 'api')")
      .run(retailer.id, HASH)
    const observe = (observedAt: number) =>
      database.sqlite
        .prepare("insert into price_observations (product_id, snapshot_id, extractor_version, observed_at, page_kind, price_cents, price_status) values (1, 1, 1, ?, 'listing', 1698, 'ok')")
        .run(observedAt)
    observe(1_000)
    expect(() => observe(2_000)).toThrow(/UNIQUE/)

    const status = applyMigrations(database)

    expect(status.isCurrent).toBe(true)
    expect(getMigrationStatus(database.sqlite).applied).toBe(status.expected)
    expect(database.sqlite.prepare('select observed_at, price_cents from price_observations').all()).toEqual([{ observed_at: 1_000, price_cents: 1698 }])
    // The same source can now speak about a product at two moments, and still only once per moment.
    expect(observe(2_000).changes).toBe(1)
    expect(() => observe(2_000)).toThrow(/UNIQUE/)
    expect(database.sqlite.pragma('foreign_key_check')).toEqual([])
  })
})

describe('sheet import records', () => {
  const record = (overrides: Record<string, unknown> = {}) => ({
    snapshotId: addSnapshot().id,
    retailerId: lowesId(),
    jobId: null,
    pipelineRunId: null,
    fileName: 'week-1.csv',
    extractorVersion: 1,
    importedAt: FIXED_NOW,
    storeNumber: '1234',
    ...overrides,
  })
  const newRun = (): number => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    cancelRun(database.db, run.id, FIXED_NOW)
    return run.id
  }
  const issue = (line: number, overrides: Partial<SheetIssueInput> = {}): SheetIssueInput => ({
    line,
    columnName: 'price',
    code: 'bad_price',
    severity: 'error',
    message: 'This is not a price',
    observationId: null,
    ...overrides,
  })

  beforeEach(() => {
    database = createTestDatabase()
    seedDatabase(database.db, FIXED_NOW)
  })

  it('stores a sheet with its row problems, in file order, and counts them', () => {
    const imports = createSheetImportRepository(database.db)
    const many = Array.from({ length: 250 }, (_, index) => issue(250 - index))
    const created = imports.create(record({ rowsRead: 300, rowsImported: 50, rowsRejected: 250 }), many)
    expect(created).toMatchObject({ rowsRead: 300, rowsUnchanged: 0, refusalCode: null })
    expect(imports.countIssues(created.id)).toBe(250)
    expect(imports.findIssues(created.id, 3).map((row) => row.line)).toEqual([1, 2, 3])
    expect(imports.findIssues(created.id, 1)[0]).toMatchObject({ code: 'bad_price', isObservationCurrent: false })
  })

  it('keeps one reading of a sheet per store', () => {
    const imports = createSheetImportRepository(database.db)
    const run = newRun()
    const created = imports.create(record({ pipelineRunId: run }), [])
    expect(imports.findReading(created.snapshotId, 1, '1234')?.id).toBe(created.id)
    expect(imports.findReading(created.snapshotId, 1, '4321')).toBeNull()
    expect(imports.findReading(created.snapshotId, 2, '1234')).toBeNull()
    expect(() => imports.create(record({ pipelineRunId: newRun() }), [])).toThrow(/UNIQUE/)
    expect(imports.create(record({ pipelineRunId: newRun(), storeNumber: '4321' }), []).id).not.toBe(created.id)
    expect(imports.findByRun(run).map((row) => row.id)).toEqual([created.id])
  })

  it('knows content as imported whatever the file was called, only for that retailer, and only for that store', () => {
    const imports = createSheetImportRepository(database.db)
    expect(imports.isContentImported(lowesId(), HASH, '1234')).toBe(false)
    imports.create(record(), [])
    expect(imports.isContentImported(lowesId(), HASH, '1234')).toBe(true)
    expect(imports.isContentImported(lowesId(), HASH, '4321')).toBe(false)
    expect(imports.isContentImported(lowesId(), 'b'.repeat(64), '1234')).toBe(false)
    expect(imports.isContentImported(lowesId() + 1, HASH, '1234')).toBe(false)
  })

  it('refuses a fractional count, a negative count, a line 0 and an unknown severity', () => {
    const imports = createSheetImportRepository(database.db)
    const first = imports.create(record(), [])
    const other = addSnapshot('import:lowes/week-2.csv', 'b'.repeat(64)).id
    expect(() => imports.create(record({ snapshotId: other, rowsRead: 1.5 }), [])).toThrow(/sheet_imports_whole_numbers_check/)
    expect(() => imports.create(record({ snapshotId: other, rowsRejected: -1 }), [])).toThrow(/sheet_imports_counts_check/)
    expect(() => imports.create(record({ snapshotId: other, rowsFlagged: -1 }), [])).toThrow(/sheet_imports_counts_check/)
    const raw = (line: number, severity: string) =>
      database.sqlite
        .prepare("insert into sheet_import_issues (sheet_import_id, line, code, severity, message) values (?, ?, 'x', ?, 'm')")
        .run(first.id, line, severity)
    expect(() => raw(0, 'error')).toThrow(/sheet_import_issues_line_check/)
    expect(() => raw(2, 'fatal')).toThrow(/sheet_import_issues_severity_check/)
    expect(raw(2, 'warning').changes).toBe(1)
  })

  it('cuts an over-long message or refusal short rather than storing a whole cell or header', () => {
    const imports = createSheetImportRepository(database.db)
    const created = imports.create(record({ refusalCode: 'wrong_columns', refusalDetail: 'y'.repeat(9_000) }), [issue(2, { message: 'x'.repeat(5_000) })])
    expect(imports.findIssues(created.id, 10)[0].message).toHaveLength(500)
    expect(created.refusalDetail).toHaveLength(1_500)
  })

  it('tells an open warning from a confirmed one', () => {
    const imports = createSheetImportRepository(database.db)
    const snapshot = addSnapshot()
    const observation = createPriceObservationRepository(database.db).insert({
      productId: addProduct().id,
      snapshotId: snapshot.id,
      extractorVersion: 1,
      jobId: null,
      pipelineRunId: null,
      observedAt: FIXED_NOW,
      pageKind: 'listing',
      price: PRICE,
      storeId: '1234',
      zipCode: null,
    })
    imports.create(record({ snapshotId: snapshot.id }), [issue(2, { severity: 'warning', code: 'large_price_move', observationId: observation.id })])
    expect(imports.hasOpenWarning(observation.id)).toBe(true)
    expect(imports.findIssues(1, 10)[0].isObservationCurrent).toBe(true)
    createPriceObservationRepository(database.db).supersede(observation.id, 9)
    expect(imports.findIssues(1, 10)[0].isObservationCurrent).toBe(false)
    database.sqlite.prepare('update sheet_import_issues set confirmed_at = 5').run()
    expect(imports.hasOpenWarning(observation.id)).toBe(false)
  })
})

describe('products and prices from a sheet', () => {
  beforeEach(() => {
    database = createTestDatabase()
    seedDatabase(database.db, FIXED_NOW)
  })

  it('keeps what an older row says out of a product that a newer row already described', () => {
    const products = createProductRepository(database.db)
    const scope = { retailerId: lowesId(), categoryId: null }
    const first = addProduct('1001', 2_000)
    expect(first).toMatchObject({ firstSeenAt: 2_000, lastSeenAt: 2_000, createdAt: WRITTEN_AT, updatedAt: WRITTEN_AT })
    const fields = { externalId: '1001', title: 'Older name', url: 'https://www.lowes.com/pd/old', brandRaw: null, modelRaw: null, upc: null, isSimulated: false }
    // A date filled in later only moves back when the product was first seen.
    expect(products.upsertFromSheet(scope, fields, 1_000, WRITTEN_AT + 1)).toEqual({ ...first, firstSeenAt: 1_000, updatedAt: WRITTEN_AT + 1 })
    expect(products.upsertFromSheet(scope, fields, 1_500, WRITTEN_AT + 2)).toMatchObject({ title: 'Battery 1001', firstSeenAt: 1_000, updatedAt: WRITTEN_AT + 1 })
    const newer = products.upsertFromSheet(scope, { ...fields, title: 'Newer name', upc: '00039800068194' }, 3_000, WRITTEN_AT + 3)
    expect(newer).toMatchObject({ id: first.id, title: 'Newer name', brandRaw: 'Energizer', modelRaw: 'E91', upc: '00039800068194', lastSeenAt: 3_000, firstSeenAt: 1_000 })
    expect(newer).toMatchObject({ createdAt: WRITTEN_AT, updatedAt: WRITTEN_AT + 3 })
    expect(products.upsertFromSheet(scope, { ...fields, title: 'Newest name' }, 4_000, WRITTEN_AT + 4).upc).toBe('00039800068194')
    expect(products.countBySimulated(lowesId())).toEqual({ real: 1, simulated: 0 })
  })

  it('brings a delisted product back only for a newer date', () => {
    const products = createProductRepository(database.db)
    const scope = { retailerId: lowesId(), categoryId: null }
    const product = addProduct('1001', 2_000)
    database.sqlite.prepare("update products set status = 'delisted' where id = ?").run(product.id)
    const fields = { externalId: '1001', title: 'Same day', url: 'https://www.lowes.com/pd/1001', brandRaw: null, modelRaw: null, upc: null, isSimulated: false }
    expect(products.upsertFromSheet(scope, fields, 2_000, WRITTEN_AT).status).toBe('delisted')
    expect(products.upsertFromSheet(scope, fields, 2_001, WRITTEN_AT).status).toBe('active')
  })

  it('finds the price on file for a moment and the newest earlier price, leaving out replaced ones', () => {
    const observations = createPriceObservationRepository(database.db)
    const product = addProduct()
    const snapshot = addSnapshot()
    const add = (observedAt: number, priceCents: number) =>
      observations.insert({
        productId: product.id,
        snapshotId: snapshot.id,
        extractorVersion: 1,
        jobId: null,
        pipelineRunId: null,
        observedAt,
        pageKind: 'listing',
        price: { ...PRICE, priceCents: cents(priceCents) },
        storeId: '1234',
        zipCode: null,
      })
    const first = add(1_000, 1000)
    const second = add(2_000, 2000)
    expect(observations.findCurrentAt(product.id, 2_000)?.id).toBe(second.id)
    expect(observations.findCurrentAt(product.id, 1_500)).toBeNull()
    expect(observations.findLatestPricedBefore(product.id, 3_000)?.id).toBe(second.id)
    expect(observations.findLatestPricedBefore(product.id, 2_000)?.id).toBe(first.id)
    expect(observations.findLatestPricedBefore(product.id, 1_000)).toBeNull()
    expect(observations.findEarliestPricedAfter(product.id, 0)?.id).toBe(first.id)
    expect(observations.findEarliestPricedAfter(product.id, 1_000)?.id).toBe(second.id)
    expect(observations.findEarliestPricedAfter(product.id, 2_000)).toBeNull()
    observations.supersede(second.id, 9_000)
    expect(observations.findCurrentAt(product.id, 2_000)).toBeNull()
    expect(observations.findLatestPricedBefore(product.id, 3_000)?.id).toBe(first.id)
    expect(observations.findEarliestPricedAfter(product.id, 1_000)).toBeNull()
    // A response that is read again says nothing new, whenever it is read; a sheet's dates go in through `insert`.
    expect(observations.record({ ...inputOf(product.id, snapshot.id), observedAt: 4_000 }, 5)).toBe('unchanged')
    expect(() => observations.insert({ ...inputOf(product.id, snapshot.id), observedAt: 1_000 })).toThrow(/UNIQUE/)
    expect(observations.insert({ ...inputOf(product.id, snapshot.id), observedAt: 4_000 }).observedAt).toBe(4_000)
  })

  it('settles a skipped task without a status code, so it is never counted as a call', () => {
    const tasks = createFetchTaskRepository(database.db)
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    const job = database.sqlite.prepare('select id from jobs where pipeline_run_id = ? order by id limit 1').get(run.id) as { id: number }
    const task = tasks.ensure({ pipelineRunId: run.id, retailerId: lowesId(), url: 'import:lowes/week-1.csv', kind: 'listing' })
    tasks.markSkipped(task.id, { jobId: job.id, outcomeCode: 'already_imported' })
    expect(tasks.findByRun(run.id, lowesId())).toMatchObject([{ status: 'skipped', outcomeCode: 'already_imported', httpStatus: null }])
    expect(tasks.countAnsweredSince(0)).toBe(0)
  })
})

const inputOf = (productId: number, snapshotId: number) => ({
  productId,
  snapshotId,
  extractorVersion: 1,
  jobId: null,
  pipelineRunId: null,
  pageKind: 'listing' as const,
  price: PRICE,
  storeId: '1234',
  zipCode: null,
})
