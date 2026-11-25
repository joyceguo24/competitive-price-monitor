import path from 'node:path'
import type Database from 'better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { z } from 'zod'
import type { DatabaseHandle } from './connection'
import { DbError } from './errors'

/**
 * Migrations are generated SQL files in `drizzle/`, applied only by an
 * explicit command. Both processes call `assertMigrationsCurrent` at startup
 * and refuse to run against a database that is behind, ahead of, or different
 * from the code.
 */

export const MIGRATIONS_FOLDER = path.resolve(process.cwd(), 'drizzle')
const MIGRATIONS_TABLE = '__drizzle_migrations'

type MigrationKey = Readonly<{ when: number; hash: string }>

export type MigrationStatus = Readonly<{
  expected: number
  applied: number
  isCurrent: boolean
}>

function readExpected(folder: string): readonly MigrationKey[] {
  try {
    return readMigrationFiles({ migrationsFolder: folder }).map((file) => ({
      when: file.folderMillis,
      hash: file.hash,
    }))
  } catch (error) {
    throw new DbError('schema_mismatch', `Cannot read the migrations in ${folder}`, { cause: error })
  }
}

function readApplied(sqlite: Database.Database): readonly MigrationKey[] {
  const table = sqlite
    .prepare("select name from sqlite_master where type = 'table' and name = ?")
    .get(MIGRATIONS_TABLE)
  if (table === undefined) return []
  const rows = sqlite.prepare(`select hash, created_at from ${MIGRATIONS_TABLE} order by created_at`).all()
  return z
    .array(z.object({ hash: z.string(), created_at: z.coerce.number() }))
    .parse(rows)
    .map((row) => ({ when: row.created_at, hash: row.hash }))
}

/**
 * Applies pending migrations, then verifies the result.
 *
 * Foreign keys are switched off for the duration. Changing a table in SQLite
 * means rebuilding it (create a copy, drop the original, rename), and the drop
 * fails on a table other rows point at. The generated SQL asks for foreign
 * keys off, but that request is ignored inside the transaction the migrator
 * opens, so it has to happen here, before the transaction starts. Afterwards
 * the whole database is checked for rows left pointing at nothing.
 */
export function applyMigrations(handle: DatabaseHandle, folder: string = MIGRATIONS_FOLDER): MigrationStatus {
  const { sqlite } = handle
  sqlite.pragma('foreign_keys = OFF')
  try {
    migrate(handle.db, { migrationsFolder: folder })
  } finally {
    sqlite.pragma('foreign_keys = ON')
  }
  const violations = sqlite.pragma('foreign_key_check')
  if (Array.isArray(violations) && violations.length > 0) {
    throw new DbError('schema_mismatch', `Migration left ${violations.length} rows with a broken foreign key`)
  }
  // The migrator skips a file dated earlier than the last one applied, so
  // "it ran without error" does not prove the schema is current.
  assertMigrationsCurrent(sqlite, folder)
  return getMigrationStatus(sqlite, folder)
}

export function getMigrationStatus(sqlite: Database.Database, folder: string = MIGRATIONS_FOLDER): MigrationStatus {
  const expected = readExpected(folder)
  const applied = readApplied(sqlite)
  const isCurrent =
    expected.length === applied.length &&
    expected.every((file, index) => file.when === applied[index].when && file.hash === applied[index].hash)
  return Object.freeze({ expected: expected.length, applied: applied.length, isCurrent })
}

export function assertMigrationsCurrent(sqlite: Database.Database, folder: string = MIGRATIONS_FOLDER): void {
  const status = getMigrationStatus(sqlite, folder)
  if (!status.isCurrent) {
    throw new DbError(
      'schema_mismatch',
      `Database schema does not match the code (${status.applied} applied, ${status.expected} expected, or an applied migration file was edited). Run "npm run db:migrate".`,
    )
  }
}
