import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Reading and writing the simulated cost file on disk (design doc 11):
 * `<data folder>/simulated/costs.<category>.csv`.
 */

const COSTS_FOLDER = 'simulated'
/** A category's slug becomes part of a file name, so only plain slugs are accepted. */
const SAFE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const TEMPORARY_SUFFIX = '.tmp'

/** Where a category's cost file lives, or null for a slug that could not be a file name. */
export function costFilePath(dataDir: string, categorySlug: string): string | null {
  return SAFE_SLUG.test(categorySlug) ? path.join(dataDir, COSTS_FOLDER, `costs.${categorySlug}.csv`) : null
}

export type CostFileText =
  | Readonly<{ kind: 'missing' }>
  | Readonly<{ kind: 'not_a_file' }>
  | Readonly<{ kind: 'too_large'; bytes: number }>
  | Readonly<{ kind: 'unreadable'; reason: string }>
  | Readonly<{ kind: 'text'; text: string }>

/** What the file system said, for the person who has to put it right. */
const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const NOT_UTF8 = 'it is not saved as UTF-8; in Excel, choose "CSV UTF-8 (Comma delimited)" when saving'

/**
 * The bytes as text, or a refusal when they are not UTF-8, as the sheet import
 * refuses them. Read leniently, a sign that a spreadsheet saved in another
 * encoding becomes a replacement mark, and the next line added to the file
 * would write that mark back over the owner's own byte. The byte-order mark
 * of a "CSV UTF-8" file is kept, so the file is written back as it was.
 */
function textOf(bytes: Uint8Array): CostFileText {
  try {
    return { kind: 'text', text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
  } catch {
    return { kind: 'unreadable', reason: NOT_UTF8 }
  }
}

/**
 * The file's text. A file above the limit is not read at all, and neither is
 * a folder, a pipe or a device standing under its name: those have no size to
 * check and may have no end. A file that may not be read is reported as such,
 * with the reason, and never taken for a missing one: that would write a new
 * file over it.
 */
export function readCostFileText(filePath: string, maxBytes: number): CostFileText {
  try {
    const found = statSync(filePath, { throwIfNoEntry: false })
    if (found === undefined) return { kind: 'missing' }
    if (!found.isFile()) return { kind: 'not_a_file' }
    if (found.size > maxBytes) return { kind: 'too_large', bytes: found.size }
    return textOf(readFileSync(filePath))
  } catch (error) {
    return { kind: 'unreadable', reason: reasonOf(error) }
  }
}

/**
 * Replaces the file in one step: a crash part-way leaves the old file, never
 * half of the new one. Returns why the file could not be written, or null
 * when it was.
 */
export function writeCostFile(filePath: string, text: string): string | null {
  try {
    mkdirSync(path.dirname(filePath), { recursive: true })
    const temporary = `${filePath}${TEMPORARY_SUFFIX}`
    writeFileSync(temporary, text, 'utf8')
    renameSync(temporary, filePath)
    return null
  } catch (error) {
    return reasonOf(error)
  }
}
