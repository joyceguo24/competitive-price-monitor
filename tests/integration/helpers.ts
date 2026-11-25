import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type DatabaseHandle, openDatabase } from '@/db/connection'
import { applyMigrations } from '@/db/migrations'

export type TestDatabase = DatabaseHandle & Readonly<{ filePath: string; destroy: () => void }>

/** A temporary SQLite file with the real migrations applied. No network, no shared state. */
export function createTestDatabase(options: { migrate: boolean } = { migrate: true }): TestDatabase {
  const directory = mkdtempSync(path.join(tmpdir(), 'pricing-agent-test-'))
  const filePath = path.join(directory, 'test.db')
  const handle = openDatabase(filePath)
  if (options.migrate) applyMigrations(handle)
  return Object.freeze({
    ...handle,
    filePath,
    destroy: () => {
      handle.close()
      rmSync(directory, { recursive: true, force: true })
    },
  })
}

export const FIXED_NOW = 1_795_500_000_000
