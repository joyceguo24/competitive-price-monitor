export type DbErrorCode =
  | 'pragma_not_applied'
  | 'async_transaction'
  | 'schema_mismatch'
  | 'invalid_json_column'
  | 'invalid_input'
  | 'not_found'
  | 'category_cycle'

/** A database-layer failure with a typed code (design doc 14.2). */
export class DbError extends Error {
  readonly code: DbErrorCode

  constructor(code: DbErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'DbError'
    this.code = code
  }
}
