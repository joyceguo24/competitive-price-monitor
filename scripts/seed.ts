import { assertMigrationsCurrent } from '@/db/migrations'
import { seedDatabase } from '@/db/seed'
import { runScript } from './run-script'

runScript('db:seed', (handle) => {
  assertMigrationsCurrent(handle.sqlite)
  const summary = seedDatabase(handle.db)
  return `${summary.inserted} inserted, ${summary.updated} updated, ${summary.unchanged} unchanged`
})
