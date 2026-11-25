import { applyMigrations } from '@/db/migrations'
import { runScript } from './run-script'

runScript('db:migrate', (handle) => {
  const status = applyMigrations(handle)
  return `${status.applied} of ${status.expected} migrations applied`
})
