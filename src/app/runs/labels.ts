import type { JobStatus } from '@/core/runs/stepper'

export const JOB_STATUS_LABELS: Readonly<Record<JobStatus, string>> = {
  queued: 'Waiting',
  running: 'Running',
  succeeded: 'Done',
  partial: 'Done, with gaps',
  failed: 'Failed',
  blocked: 'Needs a decision',
  cancelled: 'Cancelled',
}

/** Names for the numbers a job reports. A number without a name here is shown under its own key. */
const STAT_LABELS: Readonly<Record<string, string>> = {
  files_found: 'Sheets found',
  files_new: 'New sheets',
  files_already_imported: 'Sheets already imported',
  files_unreadable: 'Sheets that could not be opened',
  files: 'Sheets read',
  files_refused: 'Sheets refused',
  rows_read: 'Rows read',
  rows_imported: 'Rows imported',
  rows_unchanged: 'Rows already on file',
  rows_rejected: 'Rows left out',
  rows_to_confirm: 'Prices to confirm',
  calls: 'Calls made',
  listing_pages: 'Search pages',
  product_calls: 'Product calls',
  products_seen: 'Products seen',
  observations_added: 'Prices recorded',
}

export const statLabel = (key: string): string => STAT_LABELS[key] ?? key.replaceAll('_', ' ')

const REFUSAL_LABELS: Readonly<Record<string, string>> = {
  malformed_quotes: 'A quotation mark is not closed',
  no_header: 'The sheet is empty',
  wrong_columns: 'The columns do not match the template',
  too_many_rows: 'The sheet has too many rows',
}

export const refusalLabel = (code: string): string => REFUSAL_LABELS[code] ?? code

export const SEVERITY_LABELS = { error: 'Left out', warning: 'Imported, needs checking' } as const
