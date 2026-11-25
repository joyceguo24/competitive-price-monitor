import 'server-only'
import { type Executor, readTransaction } from '@/db/connection'
import { DbError } from '@/db/errors'
import { getWebDatabase } from '@/db/web-connection'

/**
 * Runs a read against one snapshot of the web process's database, so a page
 * never mixes rows from before and after a worker's commit. Returns null only when the
 * database is missing or behind the code, which `npm run setup` fixes. Any
 * other failure is rethrown for the error boundary: setup advice would be
 * wrong for it.
 */
export function readDatabase<T>(read: (tx: Executor) => T): T | null {
  try {
    return readTransaction(getWebDatabase().db, read)
  } catch (error) {
    if (error instanceof DbError && error.code === 'schema_mismatch') return null
    throw error
  }
}
