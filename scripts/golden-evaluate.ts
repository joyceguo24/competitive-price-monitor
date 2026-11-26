import { readFileSync } from 'node:fs'
import { DEFAULTS } from '@/config/defaults'
import type { AuditScore } from '@/core/match/golden'
import { describeScore, goldenFileSchema, scoreGoldenFile } from '@/core/match/golden-file'
import { readTransaction } from '@/db/connection'
import { assertMigrationsCurrent } from '@/db/migrations'
import { loadMatchAudit } from '@/db/queries/match-audit'
import { silentLogger } from '@/lib/logger'
import { adjudicatorFromEnv } from '@/llm/from-env'
import { evaluateGoldenSet } from '@/pipeline/golden-evaluation'
import { runScript } from './run-script'

/**
 * Scores the matching against the golden set: precision and recall for "same
 * item" and "same product, another pack size", for the rules alone and with
 * the adjudicator's answers already on file. It makes no call and writes
 * nothing.
 *
 *   npm run golden:evaluate                                  the labels in the database
 *   npm run golden:evaluate -- tests/golden/batteries.json   an exported file, rules alone
 *   npm run golden:evaluate -- --holdout                     also the half held back; for the final check only
 *
 * "With the adjudicator" uses the answers stored for the instructions as they
 * are now. After the instructions change, pairs settled under the old ones
 * count as unanswered here until a run has asked again.
 */
const HOLDOUT_FLAG = '--holdout'
const PERCENT = 100
const SETTINGS = { confidence: DEFAULTS.match.confidence, comparableFanOut: DEFAULTS.match.comparableFanOut }

void runScript('golden:evaluate', async (handle, env) => {
  const args = process.argv.slice(2)
  const showHoldout = args.includes(HOLDOUT_FLAG)
  const path = args.find((arg) => arg !== HOLDOUT_FLAG)
  if (path !== undefined) {
    const file = goldenFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
    return ['', ...describeScore(`Rules alone, from ${path}`, scoreGoldenFile(file, SETTINGS, DEFAULTS.match.minAutoConfidence), showHoldout), ''].join('\n')
  }
  assertMigrationsCurrent(handle.sqlite)
  // No client: only answers already on file are used.
  const adjudicator = adjudicatorFromEnv({ db: handle.db, env, log: silentLogger, now: Date.now, client: null })
  const report = await evaluateGoldenSet({ db: handle.db, settings: SETTINGS, minAutoConfidence: DEFAULTS.match.minAutoConfidence, adjudicator, now: Date.now })
  const audit = readTransaction(handle.db, loadMatchAudit)
  const auditLine = (name: string, score: AuditScore): string =>
    `  ${name}: ${score.precision === null ? 'none audited yet' : `${(score.precision * PERCENT).toFixed(1)}% (a person agreed with ${score.agreed} of ${score.audited} audited)`}`
  const auditLines = ['Audit of pairs accepted without a person (Matches page, "Settled without a person")', auditLine('same item', audit.exact), auditLine('another pack size', audit.equivalent)]
  if (report.file.sources.length === 0) return ['no product of the golden set has been labelled yet. Label some on the Matches page, under Golden set', ...auditLines, ''].join('\n')
  return [
    '',
    ...describeScore('Rules alone', report.rulesOnly, showHoldout),
    ...describeScore(`Rules and adjudicator (${report.answered} of ${report.unsettled} unsettled pairs have an answer on file)`, report.withAdjudicator, showHoldout),
    ...auditLines,
    `Near misses marked: ${report.rulesOnly.hardNegatives} of the ${DEFAULTS.golden.hardNegativeTarget} aimed for`,
    '',
  ].join('\n')
})
