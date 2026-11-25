import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeTransaction } from '@/db/connection'
import { DbError } from '@/db/errors'
import { applyMigrations, assertMigrationsCurrent, getMigrationStatus, MIGRATIONS_FOLDER } from '@/db/migrations'
import { createRetailerCategoryRepository } from '@/db/repositories/retailer-categories'
import { createRetailerRepository } from '@/db/repositories/retailers'
import { createStrategyConfigRepository } from '@/db/repositories/strategy-configs'
import { retailerCategories, retailers, strategyConfigs } from '@/db/schema'
import { seedDatabase } from '@/db/seed'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const BREAK = '\n--> statement-breakpoint\n'

let database: TestDatabase
let scratch: string

beforeEach(() => {
  database = createTestDatabase()
  scratch = mkdtempSync(path.join(tmpdir(), 'pricing-agent-migrations-'))
})

afterEach(() => {
  database.destroy()
  rmSync(scratch, { recursive: true, force: true })
})

const readJournal = (folder: string) => JSON.parse(readFileSync(path.join(folder, 'meta', '_journal.json'), 'utf8'))
/** How many migrations the project really has. */
const REAL_MIGRATIONS: number = readJournal(MIGRATIONS_FOLDER).entries.length

/** A copy of the real migrations plus one more, the way drizzle-kit would have written it. */
function folderWithExtraMigration(sql: string, whenOffset: number): string {
  const folder = path.join(scratch, 'drizzle')
  cpSync(MIGRATIONS_FOLDER, folder, { recursive: true })
  const journalFile = path.join(folder, 'meta', '_journal.json')
  const journal = JSON.parse(readFileSync(journalFile, 'utf8'))
  const last = journal.entries.at(-1)
  const tag = `${String(last.idx + 1).padStart(4, '0')}_extra`
  const entry = { ...last, idx: last.idx + 1, when: last.when + whenOffset, tag }
  writeFileSync(journalFile, JSON.stringify({ ...journal, entries: [...journal.entries, entry] }))
  writeFileSync(path.join(folder, `${tag}.sql`), sql)
  return folder
}

describe('applyMigrations', () => {
  it('can rebuild a table that seeded rows point at, and leaves foreign keys on', () => {
    seedDatabase(database.db, FIXED_NOW)
    const original = database.sqlite
      .prepare("select sql from sqlite_master where type = 'table' and name = 'retailers'")
      .get() as { sql: string }
    const rebuild = [
      'PRAGMA foreign_keys=OFF;',
      original.sql.replaceAll('retailers', '__new_retailers'),
      'INSERT INTO `__new_retailers` SELECT * FROM `retailers`;',
      'DROP TABLE `retailers`;',
      'ALTER TABLE `__new_retailers` RENAME TO `retailers`;',
      'CREATE UNIQUE INDEX `retailers_slug_unique` ON `retailers` (`slug`);',
      'PRAGMA foreign_keys=ON;',
    ].join(BREAK)

    const status = applyMigrations(database, folderWithExtraMigration(rebuild, 1))

    expect(status).toEqual({ expected: REAL_MIGRATIONS + 1, applied: REAL_MIGRATIONS + 1, isCurrent: true })
    expect(database.sqlite.pragma('foreign_keys', { simple: true })).toBe(1)
    expect(createRetailerRepository(database.db).findAll()).toHaveLength(2)
    const homeDepot = createRetailerRepository(database.db).findBySlug('homedepot')
    expect(createRetailerCategoryRepository(database.db).findByRetailer(homeDepot?.id ?? 0)).toHaveLength(10)
  })

  it('restores foreign keys and reports failure when a migration breaks', () => {
    const folder = folderWithExtraMigration('CREATE TABLE `retailers` (`id` integer);', 1)
    expect(() => applyMigrations(database, folder)).toThrow()
    expect(database.sqlite.pragma('foreign_keys', { simple: true })).toBe(1)
    expect(getMigrationStatus(database.sqlite, folder)).toMatchObject({
      applied: REAL_MIGRATIONS,
      expected: REAL_MIGRATIONS + 1,
      isCurrent: false,
    })
  })

  it('fails instead of reporting success when a migration dated in the past is skipped', () => {
    const folder = folderWithExtraMigration('CREATE TABLE `late_arrival` (`id` integer);', -1000)
    expect(() => applyMigrations(database, folder)).toThrow(DbError)
  })

  it('refuses a migration that leaves a row pointing at nothing', () => {
    seedDatabase(database.db, FIXED_NOW)
    const folder = folderWithExtraMigration('DELETE FROM `categories` WHERE `slug` = \'batteries-aa\';', 1)
    expect(() => applyMigrations(database, folder)).toThrow(/broken foreign key/)
  })
})

describe('assertMigrationsCurrent', () => {
  it('notices an applied migration file that was edited afterwards', () => {
    const folder = path.join(scratch, 'edited')
    cpSync(MIGRATIONS_FOLDER, folder, { recursive: true })
    const file = path.join(folder, '0000_initial_schema.sql')
    writeFileSync(file, `${readFileSync(file, 'utf8')}\n-- edited after it was applied\n`)
    expect(getMigrationStatus(database.sqlite, folder).isCurrent).toBe(false)
    expect(() => assertMigrationsCurrent(database.sqlite, folder)).toThrow(/edited/)
  })
})

describe('writeTransaction with an async body', () => {
  const row = {
    slug: 'late',
    name: 'Late',
    baseUrl: 'https://late.test',
    role: 'competitor' as const,
    allowedHosts: '{"schema_version":1,"hosts":[]}',
    acquireMode: 'api' as const,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
  }

  it('refuses an async function before running it, so a write after an await never happens', async () => {
    const calls: string[] = []
    const body = async (tx: Parameters<Parameters<typeof writeTransaction>[1]>[0]) => {
      calls.push('started')
      await Promise.resolve()
      tx.insert(retailers).values(row).run()
    }
    expect(() => writeTransaction(database.db, body)).toThrow(DbError)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(calls).toEqual([])
    expect(database.db.select().from(retailers).all()).toEqual([])
  })

  it('does not leave an unhandled rejection behind when a returned promise fails later', async () => {
    const body = () => Promise.reject(new Error('late failure'))
    expect(() => writeTransaction(database.db, body)).toThrow(DbError)
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
})

describe('whole-number and barcode constraints', () => {
  const insertProduct = (upc: string | null, packCount: number | null) =>
    database.sqlite
      .prepare(
        "insert into products (retailer_id, external_id, url, title, upc, pack_count, first_seen_at, last_seen_at, created_at, updated_at) values (?, ?, 'https://x.test/p', 'AA', ?, ?, 1, 1, 1, 1)",
      )
      .run(retailerId(), `${upc}-${packCount}`, upc, packCount)
  const retailerId = () => createRetailerRepository(database.db).findBySlug('homedepot')?.id ?? 0

  beforeEach(() => {
    seedDatabase(database.db, FIXED_NOW)
  })

  it('stores a GTIN-14 and refuses a 12-digit or non-digit barcode', () => {
    expect(insertProduct('00039800068194', 36).changes).toBe(1)
    expect(insertProduct(null, null).changes).toBe(1)
    expect(() => insertProduct('039800068194', 36)).toThrow(/products_upc_gtin14_check/)
    expect(() => insertProduct('0003980006819X', 36)).toThrow(/products_upc_gtin14_check/)
  })

  it('refuses a fractional pack count', () => {
    expect(() => insertProduct(null, 1.5)).toThrow(/products_whole_numbers_check/)
  })

  it('refuses dollars where cents belong, and accepts large whole amounts', () => {
    const product = database.sqlite.prepare('select id from products limit 1').get() as { id: number } | undefined
    const productId = product?.id ?? Number(insertProduct(null, 4).lastInsertRowid)
    const cost = (unitCostCents: number) =>
      database.sqlite
        .prepare(
          "insert or replace into product_costs (product_id, unit_cost_cents, weekly_units, source, seed, basis_price_cents, generated_at) values (?, ?, 10, 'simulated', 1, 1587, 1)",
        )
        .run(productId, unitCostCents)
    expect(() => cost(15.87)).toThrow(/product_costs_whole_numbers_check/)
    expect(cost(1587).changes).toBe(1)
    expect(cost(5_000_000_000).changes).toBe(1)
  })
})

describe('seed retirement', () => {
  it('turns off an entry point and a strategy that are no longer in the seed data', () => {
    seedDatabase(database.db, FIXED_NOW)
    const homeDepot = createRetailerRepository(database.db).findBySlug('homedepot')
    const batteries = database.sqlite.prepare("select id from categories where slug = 'batteries'").get() as { id: number }
    const stale = createRetailerCategoryRepository(database.db).upsert({
      retailerId: homeDepot?.id ?? 0,
      categoryId: batteries.id,
      entryUrl: 'serpapi:home_depot?q=old%20query',
      label: 'An old query',
      isActive: true,
    }).entry
    const [template] = createStrategyConfigRepository(database.db).findActive()
    database.db
      .insert(strategyConfigs)
      .values({ name: 'Retired idea', strategyType: 'match', params: JSON.stringify(template.params), createdAt: FIXED_NOW })
      .run()

    const summary = seedDatabase(database.db, FIXED_NOW + 1)

    expect(summary).toEqual({ inserted: 0, updated: 2, unchanged: 23 })
    expect(database.db.select().from(retailerCategories).where(eq(retailerCategories.id, stale.id)).get()?.isActive).toBe(false)
    expect(createStrategyConfigRepository(database.db).findActive().map((row) => row.name)).toEqual(['Match', 'Beat by 5%'])
    expect(seedDatabase(database.db, FIXED_NOW + 2)).toEqual({ inserted: 0, updated: 0, unchanged: 23 })
  })
})
