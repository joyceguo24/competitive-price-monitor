import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readSync } from 'node:fs'
import path from 'node:path'

/**
 * Reads hand-entered price sheets from `data/import/<retailer>/` (design doc
 * 5.1). Only plain `.csv` files directly in that folder are seen: no
 * subfolders, no hidden or lock files, and no links, so a sheet can only be
 * a file someone put there.
 */

export type ImportLimits = Readonly<{
  /** A larger file is refused, not read. */
  maxFileBytes: number
  /** More sheets than this waiting at once is refused whole, so nothing is half imported. */
  maxFiles: number
}>

export type ImportFile = Readonly<{ name: string; byteSize: number }>

export type ImportFileErrorCode = 'bad_name' | 'not_a_file' | 'not_readable' | 'changed_while_reading' | 'too_large' | 'too_many_files' | 'not_utf8'

/** Why a sheet could not be read. The message is written for the person who saved the file. */
export class ImportFileError extends Error {
  readonly code: ImportFileErrorCode

  constructor(code: ImportFileErrorCode, message: string) {
    super(message)
    this.name = 'ImportFileError'
    this.code = code
  }
}

const FOLDER_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const SHEET_EXTENSION = '.csv'
/** Hidden files, and the lock files spreadsheet programs leave beside an open sheet. */
const IGNORED_PREFIXES: readonly string[] = ['.', '~']

const folderOf = (importRoot: string, retailerSlug: string): string => {
  if (!FOLDER_NAME.test(retailerSlug)) throw new ImportFileError('bad_name', 'The retailer folder name is not valid')
  return path.join(path.resolve(importRoot), retailerSlug)
}

const isSheetName = (name: string): boolean =>
  name.toLowerCase().endsWith(SHEET_EXTENSION) && !IGNORED_PREFIXES.some((prefix) => name.startsWith(prefix))

/** The size of a plain file, or null for anything else (a folder, a link, nothing at all). */
const plainFileSize = (target: string): number | null => {
  const stats = lstatSync(target, { throwIfNoEntry: false })
  return stats?.isFile() === true ? stats.size : null
}

const namesIn = (folder: string): readonly string[] => {
  try {
    return readdirSync(folder)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

/** The sheets waiting in a retailer's folder, by name. A missing folder holds none. */
export function listImportFiles(importRoot: string, retailerSlug: string, limits: ImportLimits): readonly ImportFile[] {
  const folder = folderOf(importRoot, retailerSlug)
  const files = namesIn(folder)
    .filter(isSheetName)
    .toSorted()
    .flatMap((name) => {
      const byteSize = plainFileSize(path.join(folder, name))
      return byteSize === null ? [] : [{ name, byteSize }]
    })
  if (files.length > limits.maxFiles) {
    throw new ImportFileError('too_many_files', `${files.length} sheets are waiting; the most allowed at once is ${limits.maxFiles}`)
  }
  return files
}

/** Opening refuses a link, and never waits on something that is not a file (a pipe would wait forever). */
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK

function openPlainFile(target: string, name: string): number {
  try {
    return openSync(target, OPEN_FLAGS)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ELOOP' || code === 'ENXIO') throw new ImportFileError('not_a_file', `${name} is not a file in the import folder`)
    if (code === 'EACCES' || code === 'EPERM') throw new ImportFileError('not_readable', `${name} cannot be opened. Check the file's permissions`)
    throw error
  }
}

/**
 * The bytes of a plain file. The file is opened once and every check is made
 * on the open file, so it cannot be swapped for something else in between,
 * and no more than the limit is ever read.
 */
function readPlainFile(target: string, name: string, maxBytes: number): Uint8Array {
  const descriptor = openPlainFile(target, name)
  try {
    const stats = fstatSync(descriptor)
    if (!stats.isFile()) throw new ImportFileError('not_a_file', `${name} is not a file in the import folder`)
    const buffer = Buffer.alloc(Math.min(stats.size, maxBytes) + 1)
    let length = 0
    for (let read = -1; read !== 0 && length < buffer.length; length += read) {
      read = readSync(descriptor, buffer, length, buffer.length - length, null)
    }
    if (length > maxBytes) throw new ImportFileError('too_large', `${name} is larger than ${maxBytes} bytes, the most allowed`)
    // A file being saved while it is read could end in half a row, and half a price is still a price.
    if (length !== stats.size || fstatSync(descriptor).size !== stats.size) {
      throw new ImportFileError('changed_while_reading', `${name} changed while it was being read. Run again once it is saved`)
    }
    return buffer.subarray(0, length)
  } finally {
    closeSync(descriptor)
  }
}

/** One sheet as text. Refused unless it is a plain file in the retailer's folder, small enough, and UTF-8. */
export function readImportFile(importRoot: string, retailerSlug: string, name: string, limits: ImportLimits): string {
  const folder = folderOf(importRoot, retailerSlug)
  if (path.basename(name) !== name || !isSheetName(name)) throw new ImportFileError('bad_name', 'A sheet is a .csv file directly in the import folder')
  const bytes = readPlainFile(path.join(folder, name), name, limits.maxFileBytes)
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch (error) {
    if (!(error instanceof TypeError)) throw error
    throw new ImportFileError('not_utf8', `${name} is not saved as UTF-8. In Excel, choose "CSV UTF-8 (Comma delimited)" when saving`)
  }
}
