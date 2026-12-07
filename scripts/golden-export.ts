import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DEFAULTS } from '@/config/defaults'
import { readTransaction } from '@/db/connection'
import { assertMigrationsCurrent } from '@/db/migrations'
import { buildGoldenFile } from '@/db/queries/golden-page'
import { runScript } from './run-script'

/**
 * Writes the labelled part of the golden set to a file, with the products as
 * the matching rules read them, so the rules can be scored from the file
 * alone (`npm run golden:evaluate -- <file>`). The database is only read.
 *
 *   npm run golden:export
 */
void runScript('golden:export', (handle) => {
  assertMigrationsCurrent(handle.sqlite)
  const file = readTransaction(handle.db, buildGoldenFile)
  if (file.sources.length === 0) throw new Error('No product of the golden set has been labelled yet, so there is nothing to export')
  const target = DEFAULTS.golden.exportPath
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, `${JSON.stringify(file, null, 2)}\n`)
  const pairs = file.sources.reduce((sum, source) => sum + source.candidates.length, 0)
  return `${file.sources.length} labelled products and ${pairs} pairs written to ${target}${file.simulated ? ' (our side is SIMULATED data)' : ''}`
})
