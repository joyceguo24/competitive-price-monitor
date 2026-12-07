import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { IN_MEMORY, openDatabase, writeTransaction } from '@/db/connection'
import { DbError } from '@/db/errors'
import { assertMigrationsCurrent, getMigrationStatus } from '@/db/migrations'
import { categories, priceObservations, retailers, snapshots } from '@/db/schema'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const retailerRow = {
  slug: 'homedepot',
  name: 'The Home Depot',
  baseUrl: 'https://www.homedepot.com',
  role: 'competitor' as const,
  allowedHosts: '{"schema_version":1,"hosts":[]}',
  acquireMode: 'api' as const,
  createdAt: FIXED_NOW,
  updatedAt: FIXED_NOW,
}

describe('openDatabase', () => {
  let database: TestDatabase

  beforeEach(() => {
    database = createTestDatabase()
  })

  afterEach(() => {
    database.destroy()
  })

  it('applies the required pragmas on every connection', () => {
    const second = openDatabase(database.filePath)
    try {
      for (const { sqlite } of [database, second]) {
        expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1)
        expect(sqlite.pragma('journal_mode', { simple: true })).toBe('wal')
        expect(sqlite.pragma('busy_timeout', { simple: true })).toBe(5000)
        expect(sqlite.pragma('synchronous', { simple: true })).toBe(1)
      }
    } finally {
      second.close()
    }
  })

  it('opens an in-memory database without requiring WAL', () => {
    const memory = openDatabase(IN_MEMORY)
    expect(memory.sqlite.pragma('foreign_keys', { simple: true })).toBe(1)
    memory.close()
  })

  it('enforces foreign keys: an orphan row is refused', () => {
    const insertOrphan = () =>
      database.db
        .insert(categories)
        .values({
          slug: 'orphan',
          name: 'Orphan',
          parentId: 9999,
          matchingProfile: 'batteries',
          createdAt: FIXED_NOW,
          updatedAt: FIXED_NOW,
        })
        .run()
    expect(insertOrphan).toThrow(/FOREIGN KEY constraint failed/)
  })

  it('refuses an enum value outside its list', () => {
    const insertBadRole = () =>
      database.sqlite
        .prepare(
          "insert into retailers (slug, name, base_url, role, allowed_hosts, acquire_mode, created_at, updated_at) values ('x', 'X', 'https://x.test', 'partner', '{}', 'api', 1, 1)",
        )
        .run()
    expect(insertBadRole).toThrow(/CHECK constraint failed: retailers_role_check/)
  })

  it('can never store a zero price, or a price on a non-ok observation', () => {
    const retailer = database.db.insert(retailers).values(retailerRow).returning().get()
    const snapshot = database.db
      .insert(snapshots)
      .values({
        retailerId: retailer.id,
        kind: 'listing',
        url: 'serpapi:home_depot?q=AA',
        path: 'homedepot/a.json',
        contentHash: 'abc',
        byteSize: 10,
        capturedAt: FIXED_NOW,
        captureMode: 'api',
      })
      .returning()
      .get()
    const product = database.sqlite
      .prepare(
        "insert into products (retailer_id, external_id, url, title, first_seen_at, last_seen_at, created_at, updated_at) values (?, '100232088', 'https://x.test/p', 'AA', 1, 1, 1, 1) returning id",
      )
      .get(retailer.id) as { id: number }
    const observation = (priceCents: number | null, priceStatus: 'ok' | 'hidden', extractorVersion: number) =>
      database.db
        .insert(priceObservations)
        .values({
          productId: product.id,
          snapshotId: snapshot.id,
          extractorVersion,
          observedAt: FIXED_NOW,
          pageKind: 'listing',
          priceCents,
          priceStatus,
        })
        .run()

    expect(() => observation(0, 'ok', 1)).toThrow(/price_matches_status_check/)
    expect(() => observation(-5, 'ok', 1)).toThrow(/price_matches_status_check/)
    expect(() => observation(null, 'ok', 1)).toThrow(/price_matches_status_check/)
    expect(() => observation(1587, 'hidden', 1)).toThrow(/price_matches_status_check/)
    expect(observation(1587, 'ok', 1).changes).toBe(1)
    expect(observation(null, 'hidden', 2).changes).toBe(1)
    expect(() => observation(1587, 'ok', 1)).toThrow(/UNIQUE constraint failed/)
  })
})

describe('writeTransaction', () => {
  let database: TestDatabase

  beforeEach(() => {
    database = createTestDatabase()
  })

  afterEach(() => {
    database.destroy()
  })

  it('commits a synchronous body and returns its value', () => {
    const id = writeTransaction(database.db, (tx) => tx.insert(retailers).values(retailerRow).returning().get().id)
    expect(database.db.select().from(retailers).all().map((row) => row.id)).toEqual([id])
  })

  it('rolls back when the body throws', () => {
    const attempt = () =>
      writeTransaction(database.db, (tx) => {
        tx.insert(retailers).values(retailerRow).run()
        throw new Error('boom')
      })
    expect(attempt).toThrow('boom')
    expect(database.db.select().from(retailers).all()).toEqual([])
  })

  it('rejects and rolls back an async body', () => {
    const attempt = () =>
      writeTransaction(database.db, (tx) => {
        tx.insert(retailers).values(retailerRow).run()
        return Promise.resolve('too late')
      })
    expect(attempt).toThrow(DbError)
    expect(database.db.select().from(retailers).all()).toEqual([])
  })
})

describe('migrations', () => {
  it('reports an unmigrated database and refuses to run on it', () => {
    const database = createTestDatabase({ migrate: false })
    try {
      expect(getMigrationStatus(database.sqlite)).toMatchObject({ applied: 0, isCurrent: false })
      expect(() => assertMigrationsCurrent(database.sqlite)).toThrow(/npm run db:migrate/)
    } finally {
      database.destroy()
    }
  })

  it('reports a migrated database as current and creates all 20 tables', () => {
    const database = createTestDatabase()
    try {
      const status = getMigrationStatus(database.sqlite)
      expect(status.isCurrent).toBe(true)
      expect(status.applied).toBe(status.expected)
      expect(() => assertMigrationsCurrent(database.sqlite)).not.toThrow()
      const tables = database.sqlite
        .prepare("select name from sqlite_master where type = 'table' and name not like '\\_\\_%' escape '\\' and name not like 'sqlite_%'")
        .all()
      expect(tables).toHaveLength(20)
    } finally {
      database.destroy()
    }
  })

  it('fails clearly when the migration journal is missing', () => {
    const database = createTestDatabase({ migrate: false })
    try {
      expect(() => getMigrationStatus(database.sqlite, '/nonexistent-folder')).toThrow(DbError)
    } finally {
      database.destroy()
    }
  })
})
