/**
 * Writing comma-separated text that `parseCsv` reads back, and that a
 * spreadsheet opens safely. Product titles come from other people's pages: a
 * title starting with "=" would otherwise run as a formula on the machine of
 * whoever opens the file.
 */

export type CsvCell = string | number | null

/** A semicolon ends a cell where a comma is the decimal sign, so a cell holding one is quoted too. */
const NEEDS_QUOTES = /[",;\r\n]|^\s|\s$/
/** What a spreadsheet takes as the start of a formula, in its plain and its full-width form. */
const STARTS_A_FORMULA = /^[=+\-@＝＋－＠]/
/** A leading tab or carriage return is dropped on opening, and what follows is then read as the cell. */
const STARTS_WITH_CONTROL = /^[\t\r]/
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/
const TEXT_MARK = "'"
const LINE_END = '\n'

/** True for text a spreadsheet could run. Leading spaces hide nothing: some spreadsheets trim them first. */
function couldRun(value: string): boolean {
  const shown = value.trimStart()
  return STARTS_WITH_CONTROL.test(value) || (STARTS_A_FORMULA.test(shown) && !PLAIN_NUMBER.test(shown))
}

/**
 * True for text that is written with a leading apostrophe: text a spreadsheet
 * could run, and text whose own first apostrophe would otherwise be taken for
 * that mark when the file is read back ("'=A" would come back as "=A").
 */
function needsTextMark(value: string): boolean {
  return couldRun(value) || (value.startsWith(TEXT_MARK) && needsTextMark(value.slice(TEXT_MARK.length)))
}

/** One cell, quoted where the format asks for it. Text a spreadsheet would run gets a leading apostrophe. */
export function csvCell(value: CsvCell): string {
  if (value === null) return ''
  if (typeof value === 'number') return String(value)
  const text = needsTextMark(value) ? `${TEXT_MARK}${value}` : value
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/**
 * The text a marked cell stood for, for a file this program reads back. Text
 * that would not have been marked is returned as it is, so every text comes
 * back exactly as it was written.
 */
export function withoutTextMark(text: string): string {
  const rest = text.slice(TEXT_MARK.length)
  return text.startsWith(TEXT_MARK) && needsTextMark(rest) ? rest : text
}

/** Rows as text: one line per row, each ended by a line break. */
export function toCsv(rows: readonly (readonly CsvCell[])[]): string {
  return rows.map((row) => `${row.map(csvCell).join(',')}${LINE_END}`).join('')
}
