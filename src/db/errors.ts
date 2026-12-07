export type DbErrorCode =
  | 'pragma_not_applied'
  | 'async_transaction'
  | 'schema_mismatch'
  | 'invalid_json_column'
  | 'invalid_input'
  | 'not_found'
  | 'category_cycle'
  | 'run_already_active'
  | 'nothing_to_run'
  | 'run_not_active'
  | 'worker_already_running'
  | 'nested_transaction'
  | 'out_of_date'
  | 'recommendations_decided'
  | 'other_self_retailer'
  | 'other_store'

/** A database-layer failure with a typed code (design doc 14.2). */
export class DbError extends Error {
  readonly code: DbErrorCode

  constructor(code: DbErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'DbError'
    this.code = code
  }
}
