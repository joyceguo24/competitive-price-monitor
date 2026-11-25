import { cents, formatCents } from '@/core/money/money'
import type { PriceFact } from '@/core/prices/price-fact'
import { isLargePriceMove } from '@/core/prices/price-move'
import type { Executor } from '@/db/connection'
import { createPriceObservationRepository, type PriceObservation } from '@/db/repositories/price-observations'
import { createProductRepository, type ProductScope } from '@/db/repositories/products'
import { createSheetImportRepository, type SheetImport, type SheetIssueInput } from '@/db/repositories/sheet-imports'
import { LOWES_SHEET_EXTRACTOR_VERSION, type PriceSheet, type SheetFailureCode, type SheetRow } from '@/extract/lowes/price-sheet'

/**
 * Writes one price sheet: its products, its prices, and the record of what
 * was wrong with it. Everything here runs inside one transaction, so a sheet
 * is either imported whole or not at all.
 */

/** Where a sheet's rows are written, and the facts every one of its prices shares. */
export type SheetTarget = Readonly<{
  scope: ProductScope
  snapshotId: number
  jobId: number
  pipelineRunId: number
  fileName: string
  /** The store the sheet is for. */
  storeNumber: string
  /** True for the made-up development sheet: every product from it is marked simulated, whatever its rows say. */
  isSimulated: boolean
  /** Row errors kept per sheet; the counts stay complete. */
  maxIssues: number
  zipCode: string | null
  largeMoveBps: number
  now: number
}>

export type SheetReading = Readonly<{ ok: true; sheet: PriceSheet }> | Readonly<{ ok: false; code: SheetFailureCode; detail: string }>

type RowOutcome =
  | Readonly<{ kind: 'unchanged' }>
  | Readonly<{ kind: 'imported'; warnings: readonly SheetIssueInput[] }>
  | Readonly<{ kind: 'rejected'; error: SheetIssueInput }>

const UNCHANGED: RowOutcome = Object.freeze({ kind: 'unchanged' })
const money = (amount: number | null): string => (amount === null ? 'no price' : formatCents(cents(amount)))
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

const saysTheSame = (existing: PriceObservation, price: PriceFact): boolean =>
  existing.priceStatus === price.priceStatus &&
  existing.priceCents === price.priceCents &&
  existing.regularPriceCents === price.regularPriceCents &&
  existing.isPromo === price.isPromo &&
  existing.availability === price.availability

const issue = (row: SheetRow, severity: SheetIssueInput['severity'], code: string, message: string, observationId: number | null): SheetIssueInput => ({
  line: row.line,
  columnName: 'price',
  code,
  severity,
  message,
  observationId,
})

/** A price far from the one before it, or (for a date filled in later) from the one after it, is probably a typing slip. */
function largeMoveWarning(tx: Executor, target: SheetTarget, row: SheetRow, written: PriceObservation): readonly SheetIssueInput[] {
  const priceCents = row.price.priceCents
  if (priceCents === null) return []
  const observations = createPriceObservationRepository(tx)
  const before = observations.findLatestPricedBefore(written.productId, row.observedAt)
  if (before !== null && before.priceCents !== null && isLargePriceMove(before.priceCents, priceCents, target.largeMoveBps)) {
    const text = `The price went from ${money(before.priceCents)} on ${dayOf(before.observedAt)} to ${money(priceCents)}. Check that it was typed correctly`
    return [issue(row, 'warning', 'large_price_move', text, written.id)]
  }
  const after = observations.findEarliestPricedAfter(written.productId, row.observedAt)
  if (after !== null && after.priceCents !== null && isLargePriceMove(priceCents, after.priceCents, target.largeMoveBps)) {
    const text = `This row says ${money(priceCents)}, and the price on ${dayOf(after.observedAt)} is ${money(after.priceCents)}. Check that it was typed correctly`
    return [issue(row, 'warning', 'large_price_move', text, written.id)]
  }
  return []
}

/** The file whose price for this item and date is on file, when another sheet of this same run put it there. */
function rivalSheet(tx: Executor, target: SheetTarget, onFile: PriceObservation): string | null {
  if (onFile.pipelineRunId !== target.pipelineRunId || onFile.snapshotId === target.snapshotId) return null
  const other = createSheetImportRepository(tx).findReading(onFile.snapshotId, LOWES_SHEET_EXTRACTOR_VERSION, target.storeNumber)
  return other?.fileName ?? 'another sheet'
}

/**
 * One row. A row that repeats what is on file for that item and date adds
 * nothing. A row that says something different for a date already on file is
 * a correction: the new price is written, the old one is kept but marked as
 * replaced, and the change is reported. Two sheets of one run that disagree
 * are not a correction: nothing says which is right, so the later one's row
 * is turned away. A sheet is read once per store, so a row is only ever
 * weighed against what other sheets said.
 */
function writeRow(tx: Executor, target: SheetTarget, row: SheetRow): RowOutcome {
  const observations = createPriceObservationRepository(tx)
  const products = createProductRepository(tx)
  const known = products.findByExternalId(target.scope.retailerId, row.externalId)
  const onFile = known === null ? null : observations.findCurrentAt(known.id, row.observedAt)
  const differs = onFile !== null && !saysTheSame(onFile, row.price)
  const rival = onFile !== null && differs ? rivalSheet(tx, target, onFile) : null
  if (rival !== null) {
    const text = `"${rival}" gives a different price for this item and date in the same run. Make the two sheets agree and save the one you changed`
    return { kind: 'rejected', error: { ...issue(row, 'error', 'conflicting_sheets', text, null), columnName: 'item_number' } }
  }
  const fields = { externalId: row.externalId, title: row.title, url: row.url, brandRaw: row.brandRaw, modelRaw: row.modelRaw, upc: row.upc }
  const product = products.upsertFromSheet(target.scope, { ...fields, isSimulated: row.isSimulated || target.isSimulated }, row.observedAt, target.now)
  if (onFile !== null && !differs) return UNCHANGED
  const written = observations.insert({
    productId: product.id,
    snapshotId: target.snapshotId,
    extractorVersion: LOWES_SHEET_EXTRACTOR_VERSION,
    jobId: target.jobId,
    pipelineRunId: target.pipelineRunId,
    observedAt: row.observedAt,
    pageKind: 'listing',
    price: row.price,
    storeId: target.storeNumber,
    zipCode: target.zipCode,
  })
  if (onFile !== null) observations.supersede(onFile.id, target.now)
  const replaced =
    onFile === null
      ? []
      : [issue(row, 'warning', 'replaces_earlier_entry', `Replaces what was entered earlier for ${row.observedOn} (${money(onFile.priceCents)})`, written.id)]
  return { kind: 'imported', warnings: [...replaced, ...largeMoveWarning(tx, target, row, written)] }
}

const base = (target: SheetTarget) => ({
  snapshotId: target.snapshotId,
  retailerId: target.scope.retailerId,
  jobId: target.jobId,
  pipelineRunId: target.pipelineRunId,
  fileName: target.fileName,
  extractorVersion: LOWES_SHEET_EXTRACTOR_VERSION,
  storeNumber: target.storeNumber,
  importedAt: target.now,
})

/** Records a sheet and writes its rows, oldest date first so the newest row decides a product's title. */
export function writeSheet(tx: Executor, target: SheetTarget, reading: SheetReading): SheetImport {
  const imports = createSheetImportRepository(tx)
  if (!reading.ok) {
    return imports.create({ ...base(target), refusalCode: reading.code, refusalDetail: reading.detail }, [])
  }
  const { rows, errors } = reading.sheet
  const ordered = rows.toSorted((left, right) => left.observedAt - right.observedAt || left.line - right.line)
  const outcomes = ordered.map((row) => writeRow(tx, target, row))
  const imported = outcomes.flatMap((outcome) => (outcome.kind === 'imported' ? [outcome] : []))
  const turnedAway = outcomes.flatMap((outcome) => (outcome.kind === 'rejected' ? [outcome.error] : []))
  const rejectedLines = new Set(errors.map((error) => error.line))
  const problems: readonly SheetIssueInput[] = [
    ...errors.map((error) => ({ line: error.line, columnName: error.column, code: error.code, severity: 'error' as const, message: error.message, observationId: null })),
    ...turnedAway,
  ]
  return imports.create(
    {
      ...base(target),
      rowsRead: rows.length + rejectedLines.size,
      rowsImported: imported.length,
      rowsUnchanged: outcomes.filter((outcome) => outcome.kind === 'unchanged').length,
      rowsRejected: rejectedLines.size + turnedAway.length,
      rowsFlagged: imported.filter((outcome) => outcome.warnings.length > 0).length,
    },
    // Warnings are always kept: each belongs to a price that was written.
    [...problems.slice(0, target.maxIssues), ...imported.flatMap((outcome) => outcome.warnings)],
  )
}
