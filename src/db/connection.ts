import { mkdirSync } from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { type BetterSQLite3Database, drizzle } from 'drizzle-orm/better-sqlite3'
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core'
import { DEFAULTS } from '@/config/defaults'
import { DbError } from './errors'
import * as schema from './schema'

export type Db = BetterSQLite3Database<typeof schema>

/** A connection or an open transaction: what a repository needs to run statements. */
export type Executor = BaseSQLiteDatabase<'sync', Database.RunResult, typeof schema>

export type DatabaseHandle = Readonly<{
  db: Db
  sqlite: Database.Database
  close: () => void
}>

export const IN_MEMORY = ':memory:'
const ASYNC_BODY_MESSAGE = 'A transaction body must be synchronous and must not return a promise'

/**
 * Opens a connection with the pragmas every connection must have (design doc
 * 4.1): foreign keys on, WAL journal, 5 s busy timeout, synchronous normal.
 * Foreign keys are off by default in SQLite and are per connection, so the
 * setting is verified rather than assumed.
 */
/** The driver connection behind each database object, to tell whether a transaction is already open. */
const clients = new WeakMap<Db, Database.Database>()

export function openDatabase(filePath: string): DatabaseHandle {
  const isMemory = filePath === IN_MEMORY
  if (!isMemory) {
    mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true })
  }
  const sqlite = new Database(filePath)
  try {
    sqlite.pragma('journal_mode = WAL')
    sqlite.pragma('foreign_keys = ON')
    sqlite.pragma(`busy_timeout = ${DEFAULTS.sqlite.busyTimeoutMs}`)
    sqlite.pragma('synchronous = NORMAL')
    assertPragmas(sqlite, isMemory)
  } catch (error) {
    sqlite.close()
    throw error
  }
  const db = drizzle(sqlite, { schema })
  clients.set(db, sqlite)
  return Object.freeze({
    db,
    sqlite,
    close: () => {
      sqlite.close()
    },
  })
}

function assertPragmas(sqlite: Database.Database, isMemory: boolean): void {
  if (sqlite.pragma('foreign_keys', { simple: true }) !== 1) {
    throw new DbError('pragma_not_applied', 'SQLite foreign key enforcement could not be turned on')
  }
  const journalMode = String(sqlite.pragma('journal_mode', { simple: true })).toLowerCase()
  // An in-memory database cannot use WAL and reports "memory".
  if (!isMemory && journalMode !== 'wal') {
    throw new DbError('pragma_not_applied', `SQLite journal mode is ${journalMode}, expected wal`)
  }
}

/**
 * Runs several reads against one snapshot of the database, so a page never
 * shows rows from before and after another process's commit side by side.
 */
export function readTransaction<T>(db: Db, body: (tx: Executor) => T): T {
  return db.transaction((tx) => body(tx), { behavior: 'deferred' })
}

/**
 * Runs a write transaction in immediate mode, so lock contention waits on the
 * busy timeout at the start instead of failing partway through. The driver is
 * synchronous: an async body would commit before its awaited work ran, so a
 * body that returns a promise is rejected and rolled back.
 */
export function writeTransaction<T>(db: Db, body: (tx: Executor) => T): T {
  // Inside another transaction this would become a savepoint on that transaction's snapshot, not a write lock.
  if (clients.get(db)?.inTransaction === true) {
    throw new DbError('nested_transaction', 'A write transaction cannot start inside another transaction')
  }
  // An async function is refused before anything runs: once started, the code
  // after its first await would write outside any transaction.
  if (body.constructor.name === 'AsyncFunction') {
    throw new DbError('async_transaction', ASYNC_BODY_MESSAGE)
  }
  return db.transaction(
    (tx) => {
      const result = body(tx)
      if (result instanceof Promise) {
        // Keep a later rejection from crashing the process; the caller already gets the error below.
        result.catch(() => undefined)
        throw new DbError('async_transaction', ASYNC_BODY_MESSAGE)
      }
      return result
    },
    { behavior: 'immediate' },
  )
}
