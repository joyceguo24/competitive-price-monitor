import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ImportFileError, listImportFiles, readImportFile } from '@/acquire/import-folder'

const LIMITS = { maxFileBytes: 1_000, maxFiles: 3 }

describe('import folder', () => {
  let root: string
  const put = (relative: string, content: string | Uint8Array) => {
    const target = path.join(root, relative)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, content)
    return target
  }
  const codeOf = (action: () => unknown): string => {
    try {
      action()
    } catch (error) {
      return error instanceof ImportFileError ? error.code : `other: ${String(error)}`
    }
    return 'no error'
  }

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'pricing-agent-import-'))
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('lists the price sheets of one retailer by name, and nothing else', () => {
    put('lowes/2026-12-01.csv', 'b')
    put('lowes/2026-11-24.CSV', 'a')
    put('lowes/notes.txt', 'x')
    put('lowes/.hidden.csv', 'x')
    put('lowes/~$open-in-excel.csv', 'x')
    put('lowes/archive/old.csv', 'x')
    put('homedepot/other.csv', 'x')
    expect(listImportFiles(root, 'lowes', LIMITS)).toEqual([
      { name: '2026-11-24.CSV', byteSize: 1 },
      { name: '2026-12-01.csv', byteSize: 1 },
    ])
  })

  it('finds nothing when the folder does not exist yet', () => {
    expect(listImportFiles(root, 'lowes', LIMITS)).toEqual([])
  })

  it('does not follow a link out of the folder', () => {
    const outside = put('elsewhere/secret.csv', 'secret')
    mkdirSync(path.join(root, 'lowes'))
    symlinkSync(outside, path.join(root, 'lowes', 'linked.csv'))
    expect(listImportFiles(root, 'lowes', LIMITS)).toEqual([])
    expect(codeOf(() => readImportFile(root, 'lowes', 'linked.csv', LIMITS))).toBe('not_a_file')
  })

  it('refuses a folder with more files than allowed, so nothing is half imported', () => {
    ;['a', 'b', 'c', 'd'].forEach((name) => put(`lowes/${name}.csv`, 'x'))
    expect(codeOf(() => listImportFiles(root, 'lowes', LIMITS))).toBe('too_many_files')
  })

  it('reads a sheet as text', () => {
    put('lowes/sheet.csv', 'title\nDuracell 9V “Coppertop”\n')
    expect(readImportFile(root, 'lowes', 'sheet.csv', LIMITS)).toBe('title\nDuracell 9V “Coppertop”\n')
  })

  it('refuses a file that is too large, missing, or not saved as UTF-8', () => {
    put('lowes/big.csv', 'x'.repeat(1_001))
    // "Café" as Excel writes it in a plain (Windows-1252) CSV.
    put('lowes/excel.csv', new Uint8Array([0x43, 0x61, 0x66, 0xe9, 0x0a]))
    // UTF-16, as "Unicode Text" is saved.
    put('lowes/utf16.csv', new Uint8Array([0xff, 0xfe, 0x61, 0x00]))
    expect(codeOf(() => readImportFile(root, 'lowes', 'big.csv', LIMITS))).toBe('too_large')
    expect(codeOf(() => readImportFile(root, 'lowes', 'gone.csv', LIMITS))).toBe('not_a_file')
    expect(codeOf(() => readImportFile(root, 'lowes', 'excel.csv', LIMITS))).toBe('not_utf8')
    expect(codeOf(() => readImportFile(root, 'lowes', 'utf16.csv', LIMITS))).toBe('not_utf8')
  })

  it('reads a file of exactly the largest size allowed, and nothing past it', () => {
    put('lowes/full.csv', 'x'.repeat(LIMITS.maxFileBytes))
    put('lowes/over.csv', 'x'.repeat(LIMITS.maxFileBytes + 1))
    expect(readImportFile(root, 'lowes', 'full.csv', LIMITS)).toHaveLength(LIMITS.maxFileBytes)
    expect(() => readImportFile(root, 'lowes', 'over.csv', LIMITS)).toThrow('over.csv is larger than 1000 bytes, the most allowed')
    put('lowes/empty.csv', '')
    expect(readImportFile(root, 'lowes', 'empty.csv', LIMITS)).toBe('')
  })

  it.skipIf(process.platform === 'win32')('refuses a pipe at once instead of waiting on it for ever', () => {
    mkdirSync(path.join(root, 'lowes'))
    execFileSync('mkfifo', [path.join(root, 'lowes', 'pipe.csv')])
    expect(listImportFiles(root, 'lowes', LIMITS)).toEqual([])
    expect(codeOf(() => readImportFile(root, 'lowes', 'pipe.csv', LIMITS))).toBe('not_a_file')
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('reports a file it is not allowed to open, instead of stopping', () => {
    const target = put('lowes/locked.csv', 'x')
    chmodSync(target, 0o000)
    expect(codeOf(() => readImportFile(root, 'lowes', 'locked.csv', LIMITS))).toBe('not_readable')
    chmodSync(target, 0o600)
  })

  it('never reaches outside the retailer folder', () => {
    put('secret.csv', 'secret')
    expect(codeOf(() => readImportFile(root, 'lowes', '../secret.csv', LIMITS))).toBe('bad_name')
    expect(codeOf(() => readImportFile(root, 'lowes', 'sub/file.csv', LIMITS))).toBe('bad_name')
    expect(codeOf(() => readImportFile(root, '../lowes', 'file.csv', LIMITS))).toBe('bad_name')
    expect(codeOf(() => listImportFiles(root, 'Lowes Home', LIMITS))).toBe('bad_name')
  })

  it('says what is wrong in words a person can act on', () => {
    put('lowes/excel.csv', new Uint8Array([0xe9]))
    try {
      readImportFile(root, 'lowes', 'excel.csv', LIMITS)
    } catch (error) {
      expect((error as Error).message).toBe('excel.csv is not saved as UTF-8. In Excel, choose "CSV UTF-8 (Comma delimited)" when saving')
    }
  })
})
