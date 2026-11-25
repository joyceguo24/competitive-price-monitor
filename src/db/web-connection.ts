import 'server-only'
import { loadEnv } from '@/config/env'
import { type DatabaseHandle, openDatabase } from './connection'
import { assertMigrationsCurrent } from './migrations'

/**
 * The web process holds one connection for its lifetime. It is kept on
 * `globalThis` because dev hot reload re-evaluates modules, which would
 * otherwise open a new connection and leak the old file handle on every edit.
 */
const globalStore = globalThis as typeof globalThis & { __pricingAgentDatabase?: DatabaseHandle }

export function getWebDatabase(): DatabaseHandle {
  const existing = globalStore.__pricingAgentDatabase
  if (existing !== undefined) return existing
  const handle = openDatabase(loadEnv().databasePath)
  try {
    assertMigrationsCurrent(handle.sqlite)
  } catch (error) {
    handle.close()
    throw error
  }
  globalStore.__pricingAgentDatabase = handle
  return handle
}
