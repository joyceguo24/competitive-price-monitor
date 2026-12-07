/**
 * A strict reader for comma-separated text (RFC 4180): quoted fields, doubled
 * quotes inside them, line breaks inside quotes, and any of the three line
 * endings. Text that breaks the quoting rules is refused with its line
 * number, never repaired: a guess here would become a wrong price later.
 */

export type CsvRecord = Readonly<{
  /** The line the record starts on, counting from 1. */
  line: number
  fields: readonly string[]
}>

export type CsvResult =
  /** `isCutShort`: the text held more records than the caller's limit; reading stopped one past it. */
  | Readonly<{ ok: true; records: readonly CsvRecord[]; isCutShort: boolean }>
  | Readonly<{ ok: false; code: 'malformed_quotes'; line: number }>

const BYTE_ORDER_MARK = '﻿'
/** One field and the separator after it. Sticky: it must match exactly where the last field ended. */
const FIELD = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\n|\r|$)/y
const LINE_BREAK = /\r\n|\n|\r/g
const SEPARATOR = ','

const lineBreaksIn = (text: string): number => text.match(LINE_BREAK)?.length ?? 0
const isBlank = (fields: readonly string[]): boolean => fields.length === 1 && fields[0] === ''

type Cursor = Readonly<{ position: number; line: number }>
type RecordRead =
  | Readonly<{ ok: true; record: CsvRecord; next: Cursor; isLast: boolean }>
  | Readonly<{ ok: false; line: number }>

/** Reads fields from the cursor up to the end of the record. */
function readRecord(text: string, start: Cursor): RecordRead {
  const fields: string[] = []
  let cursor = start
  for (;;) {
    FIELD.lastIndex = cursor.position
    const match = FIELD.exec(text)
    if (match === null) return { ok: false, line: cursor.line }
    const [whole, quoted, plain, separator] = match
    fields.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'))
    cursor = { position: cursor.position + whole.length, line: cursor.line + lineBreaksIn(whole) }
    if (separator !== SEPARATOR) {
      return { ok: true, record: { line: start.line, fields }, next: cursor, isLast: separator === '' }
    }
  }
}

/** Reads the text into records. With `maxRecords`, reading stops as soon as there is one more than that. */
export function parseCsv(input: string, maxRecords = Number.POSITIVE_INFINITY): CsvResult {
  const text = input.startsWith(BYTE_ORDER_MARK) ? input.slice(BYTE_ORDER_MARK.length) : input
  const records: CsvRecord[] = []
  let cursor: Cursor = { position: 0, line: 1 }
  while (cursor.position < text.length) {
    const read = readRecord(text, cursor)
    if (!read.ok) return { ok: false, code: 'malformed_quotes', line: read.line }
    // An empty line is spacing, not a record.
    if (!isBlank(read.record.fields)) records.push(read.record)
    if (records.length > maxRecords) return { ok: true, records, isCutShort: true }
    if (read.isLast) break
    cursor = read.next
  }
  return { ok: true, records, isCutShort: false }
}
