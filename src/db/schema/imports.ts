import { sql } from 'drizzle-orm'
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { retailers } from './catalog'
import { enumCheck, ISSUE_SEVERITIES, wholeNumbers } from './enums'
import { priceObservations } from './observations'
import { jobs, pipelineRuns, snapshots } from './runs'

/**
 * One row per reading of a hand-entered price sheet (design doc 5.1). A sheet
 * is identified by its archived content, and a reading is made for one store.
 * The row is the record that the content was imported for that store: later
 * runs skip it, so importing a sheet twice changes nothing. Only a change of
 * the store setting has a sheet read again, because rows are accepted or
 * turned away by their store. A sheet that could not be read at all is
 * recorded too, with the reason.
 */
export const sheetImports = sqliteTable(
  'sheet_imports',
  {
    id: integer('id').primaryKey(),
    snapshotId: integer('snapshot_id')
      .notNull()
      .references(() => snapshots.id),
    retailerId: integer('retailer_id')
      .notNull()
      .references(() => retailers.id),
    jobId: integer('job_id').references(() => jobs.id),
    pipelineRunId: integer('pipeline_run_id').references(() => pipelineRuns.id),
    fileName: text('file_name').notNull(),
    extractorVersion: integer('extractor_version').notNull(),
    /** Data rows in the file, good or bad. */
    rowsRead: integer('rows_read').notNull().default(0),
    /** Rows that added a price observation. */
    rowsImported: integer('rows_imported').notNull().default(0),
    /** Rows that said what was already on file. */
    rowsUnchanged: integer('rows_unchanged').notNull().default(0),
    /** Rows left out because something in them was wrong. */
    rowsRejected: integer('rows_rejected').notNull().default(0),
    /** Rows that were imported and need a person to confirm them. */
    rowsFlagged: integer('rows_flagged').notNull().default(0),
    /** The store the sheet was read for: rows for any other store were turned away. */
    storeNumber: text('store_number').notNull(),
    /** Set when the whole file was refused (wrong columns, broken quoting, too many rows). */
    refusalCode: text('refusal_code'),
    refusalDetail: text('refusal_detail'),
    importedAt: integer('imported_at').notNull(),
  },
  (table) => [
    // One reading per store: a job that is run again finds the record and does nothing.
    uniqueIndex('sheet_imports_snapshot_version_store_unique').on(table.snapshotId, table.extractorVersion, table.storeNumber),
    index('sheet_imports_run_idx').on(table.pipelineRunId),
    check(
      'sheet_imports_whole_numbers_check',
      wholeNumbers(table.rowsRead, table.rowsImported, table.rowsUnchanged, table.rowsRejected, table.rowsFlagged, table.importedAt),
    ),
    check(
      'sheet_imports_counts_check',
      sql`${table.rowsRead} >= 0 and ${table.rowsImported} >= 0 and ${table.rowsUnchanged} >= 0 and ${table.rowsRejected} >= 0 and ${table.rowsFlagged} >= 0`,
    ),
  ],
)

/**
 * What was wrong with a sheet, row by row. An `error` row was left out. A
 * `warning` row was imported but needs a person's eye: `observation_id`
 * points at the price it is about, and `confirmed_at` is set once someone
 * has confirmed it.
 */
export const sheetImportIssues = sqliteTable(
  'sheet_import_issues',
  {
    id: integer('id').primaryKey(),
    sheetImportId: integer('sheet_import_id')
      .notNull()
      .references(() => sheetImports.id),
    /** The line of the file, counting the header as line 1. */
    line: integer('line').notNull(),
    /** The column the problem is in, or null when it concerns the whole row. */
    columnName: text('column_name'),
    code: text('code').notNull(),
    severity: text('severity', { enum: ISSUE_SEVERITIES }).notNull(),
    message: text('message').notNull(),
    observationId: integer('observation_id').references(() => priceObservations.id),
    confirmedAt: integer('confirmed_at'),
  },
  (table) => [
    index('sheet_import_issues_import_idx').on(table.sheetImportId, table.line),
    index('sheet_import_issues_observation_idx').on(table.observationId),
    enumCheck('sheet_import_issues_severity_check', table.severity, ISSUE_SEVERITIES),
    check('sheet_import_issues_line_check', sql`${table.line} >= 1 and typeof(${table.line}) = 'integer'`),
  ],
)
