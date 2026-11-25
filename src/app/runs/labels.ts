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
  products: 'Products',
  written: 'Changed',
  unchanged: 'Unchanged',
  in_scope: 'Compared',
  out_of_scope: 'Not compared',
  out_charger: 'Chargers',
  out_bundle: 'Sold with a charger or device',
  out_accessory: 'Accessories',
  out_device: 'Devices',
  out_power_tool_pack: 'Power-tool batteries',
  out_vehicle_battery: 'Vehicle or lead-acid batteries',
  out_device_pack: 'Battery packs for a device',
  out_multi_size: 'Several sizes in one pack',
  out_size_outside_vocabulary: 'Sizes not compared',
  complete: 'With complete attributes',
  incomplete: 'Missing an attribute',
  conflicts: 'Sources disagree',
  assumed_single: 'Count assumed to be one',
  unknown_brands: 'Brands not in the brand list',
  unknown_lines: 'Without a known product line',
  unreadable_details: 'Stored details that could not be read',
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
