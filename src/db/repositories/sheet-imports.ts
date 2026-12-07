import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import type { Executor } from '../connection'
import { priceObservations, sheetImportIssues, sheetImports, snapshots } from '../schema'

export type SheetImport = Readonly<typeof sheetImports.$inferSelect>
export type SheetImportIssue = Readonly<typeof sheetImportIssues.$inferSelect>

/** A row problem, and whether the price it is about is still the one on file. */
export type SheetIssueState = SheetImportIssue & Readonly<{ isObservationCurrent: boolean }>

export type SheetImportInput = Readonly<Omit<typeof sheetImports.$inferInsert, 'id'>>

/** One problem with one row. Codes are plain text here: the parsers that name them live in another layer. */
export type SheetIssueInput = Readonly<{
  line: number
  columnName: string | null
  code: string
  severity: SheetImportIssue['severity']
  message: string
  /** The price a warning is about. */
  observationId: number | null
}>

const MAX_MESSAGE_LENGTH = 500
const MAX_REFUSAL_DETAIL_LENGTH = 1_500
const INSERT_CHUNK = 100

const chunksOf = <T>(values: readonly T[]): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(values.length / INSERT_CHUNK) }, (_, index) => values.slice(index * INSERT_CHUNK, (index + 1) * INSERT_CHUNK))

/**
 * The record of price sheets that were read and what was wrong with them.
 * A reading is what makes a sheet's content "imported" for a store: the same
 * content is never read into the database twice for that store.
 */
export function createSheetImportRepository(executor: Executor) {
  return Object.freeze({
    /** Records a sheet and its row problems together. Call inside the transaction that writes its prices. */
    create: (input: SheetImportInput, issues: readonly SheetIssueInput[]): SheetImport => {
      const refusalDetail = input.refusalDetail?.slice(0, MAX_REFUSAL_DETAIL_LENGTH) ?? null
      const created = executor
        .insert(sheetImports)
        .values({ ...input, refusalDetail })
        .returning()
        .get()
      chunksOf(issues).forEach((chunk) => {
        executor
          .insert(sheetImportIssues)
          .values(chunk.map((issue) => ({ ...issue, message: issue.message.slice(0, MAX_MESSAGE_LENGTH), sheetImportId: created.id })))
          .run()
      })
      return created
    },

    /** The reading of an archived sheet for a store, if one was made. */
    findReading: (snapshotId: number, extractorVersion: number, storeNumber: string): SheetImport | null =>
      executor
        .select()
        .from(sheetImports)
        .where(
          and(eq(sheetImports.snapshotId, snapshotId), eq(sheetImports.extractorVersion, extractorVersion), eq(sheetImports.storeNumber, storeNumber)),
        )
        .get() ?? null,

    /** True when a sheet with this content was already imported for the retailer and store, under any file name. */
    isContentImported: (retailerId: number, contentHash: string, storeNumber: string): boolean =>
      executor
        .select({ id: sheetImports.id })
        .from(sheetImports)
        .innerJoin(snapshots, eq(snapshots.id, sheetImports.snapshotId))
        .where(and(eq(sheetImports.retailerId, retailerId), eq(snapshots.contentHash, contentHash), eq(sheetImports.storeNumber, storeNumber)))
        .limit(1)
        .get() !== undefined,

    findByRun: (pipelineRunId: number): readonly SheetImport[] =>
      executor.select().from(sheetImports).where(eq(sheetImports.pipelineRunId, pipelineRunId)).orderBy(asc(sheetImports.id)).all(),

    /** A sheet's problems in file order, up to a limit. */
    findIssues: (sheetImportId: number, limit: number): readonly SheetIssueState[] =>
      executor
        .select({ issue: sheetImportIssues, supersededAt: priceObservations.supersededAt })
        .from(sheetImportIssues)
        .leftJoin(priceObservations, eq(priceObservations.id, sheetImportIssues.observationId))
        .where(eq(sheetImportIssues.sheetImportId, sheetImportId))
        .orderBy(asc(sheetImportIssues.line), asc(sheetImportIssues.id))
        .limit(limit)
        .all()
        .map((row) => ({ ...row.issue, isObservationCurrent: row.issue.observationId !== null && row.supersededAt === null })),

    countIssues: (sheetImportId: number): number =>
      executor
        .select({ count: sql<number>`count(*)` })
        .from(sheetImportIssues)
        .where(eq(sheetImportIssues.sheetImportId, sheetImportId))
        .get()?.count ?? 0,

    /** True when a price carries a warning nobody has confirmed yet. */
    hasOpenWarning: (observationId: number): boolean =>
      executor
        .select({ id: sheetImportIssues.id })
        .from(sheetImportIssues)
        .where(
          and(eq(sheetImportIssues.observationId, observationId), eq(sheetImportIssues.severity, 'warning'), isNull(sheetImportIssues.confirmedAt)),
        )
        .limit(1)
        .get() !== undefined,
  })
}

export type SheetImportRepository = ReturnType<typeof createSheetImportRepository>
