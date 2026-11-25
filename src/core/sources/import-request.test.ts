import { describe, expect, it } from 'vitest'
import { importRequest, ImportRequestError, parseImportRequest } from './import-request'

describe('import request text', () => {
  it('names a file and reads the name back, whatever characters it holds', () => {
    for (const name of ['2026-11-24.csv', 'Lowes batteries (week 2).csv', 'prix à jour.csv', 'a%2Fb.csv']) {
      const text = importRequest('lowes', name)
      expect(text.startsWith('import:lowes/')).toBe(true)
      expect(parseImportRequest(text)).toEqual({ folder: 'lowes', name })
    }
    expect(importRequest('lowes', '2026-11-24.csv')).toBe('import:lowes/2026-11-24.csv')
  })

  it.each([
    ['../lowes', 'a.csv'],
    ['Lowes', 'a.csv'],
    ['lowes', '../a.csv'],
    ['lowes', 'sub/a.csv'],
    ['lowes', 'sub\\a.csv'],
    ['lowes', '..'],
    ['lowes', ''],
  ])('refuses to name %s / %s', (folder, name) => {
    expect(() => importRequest(folder, name)).toThrow(ImportRequestError)
  })

  it.each([
    'serpapi:home_depot?q=batteries',
    'import:lowes',
    'import:lowes/a/b.csv',
    'import:../etc/passwd',
    'import:lowes/..',
    'import:lowes/%2E%2E',
    'import:lowes/a%2Fb.csv',
    'import:lowes/%E0%A4%A',
    'import:lowes/',
  ])('refuses to read %s', (text) => {
    expect(() => parseImportRequest(text)).toThrow(ImportRequestError)
  })
})
