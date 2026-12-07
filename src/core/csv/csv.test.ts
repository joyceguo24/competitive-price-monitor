import { describe, expect, it } from 'vitest'
import { parseCsv } from './csv'

const fields = (text: string) => {
  const result = parseCsv(text)
  if (!result.ok) throw new Error(`refused at line ${result.line}`)
  return result.records.map((record) => record.fields)
}

describe('parseCsv', () => {
  it('reads plain rows with any line ending, with or without a final one', () => {
    expect(fields('a,b\n1,2\n')).toEqual([['a', 'b'], ['1', '2']])
    expect(fields('a,b\r\n1,2')).toEqual([['a', 'b'], ['1', '2']])
    expect(fields('a,b\r1,2\r')).toEqual([['a', 'b'], ['1', '2']])
  })

  it('keeps empty fields, including the first and the last', () => {
    expect(fields(',b,\n,,')).toEqual([['', 'b', ''], ['', '', '']])
  })

  it('reads quoted fields with commas, doubled quotes and line breaks inside', () => {
    expect(fields('"AA, 8-pack","9V ""MAX""","two\nlines",""\nnext,row')).toEqual([
      ['AA, 8-pack', '9V "MAX"', 'two\nlines', ''],
      ['next', 'row'],
    ])
  })

  it('keeps spaces as typed', () => {
    expect(fields(' a , b ')).toEqual([[' a ', ' b ']])
  })

  it('drops a byte order mark and skips empty lines', () => {
    expect(fields('﻿a,b\n\n\r\n1,2\n\n')).toEqual([['a', 'b'], ['1', '2']])
  })

  it('numbers each record by the line it starts on, counting lines inside quotes', () => {
    const result = parseCsv('h\n\n"one\ntwo"\nlast')
    expect(result.ok && result.records.map((record) => record.line)).toEqual([1, 3, 5])
  })

  it('stops one record past a limit and says so', () => {
    const text = 'a\nb\nc\nd\n"unclosed'
    expect(parseCsv(text, 2)).toMatchObject({ ok: true, isCutShort: true, records: [{ fields: ['a'] }, { fields: ['b'] }, { fields: ['c'] }] })
    expect(parseCsv('a\nb', 2)).toMatchObject({ ok: true, isCutShort: false })
    expect(parseCsv(text)).toMatchObject({ ok: false, code: 'malformed_quotes', line: 5 })
  })

  it('reads empty text as no records', () => {
    expect(fields('')).toEqual([])
    expect(fields('\n\n')).toEqual([])
  })

  it.each([
    ['a,b\n1,"unclosed\n3,4', 2],
    ['a,b\nab"c,2', 2],
    ['"closed"x,2', 1],
    ['ok\nok\n"a" ,b', 3],
  ])('refuses broken quoting instead of repairing it: %j', (text, line) => {
    expect(parseCsv(text)).toEqual({ ok: false, code: 'malformed_quotes', line })
  })

  it('reads a large file quickly', () => {
    const text = Array.from({ length: 5_000 }, (_, index) => `${index},"Battery, ""MAX"" ${index}",9.99`).join('\n')
    const started = Date.now()
    expect(fields(text)).toHaveLength(5_000)
    expect(Date.now() - started).toBeLessThan(1_000)
  })
})
