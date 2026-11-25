import { assertMigrationsCurrent } from '@/db/migrations'
import { seedDatabase } from '@/db/seed'
import { runScript } from './run-script'

void runScript('db:seed', (handle, env) => {
  assertMigrationsCurrent(handle.sqlite)
  const summary = seedDatabase(handle.db, Date.now(), { lowesStoreNumber: env.lowesStoreNumber })
  return `${summary.inserted} inserted, ${summary.updated} updated, ${summary.unchanged} unchanged`
})
