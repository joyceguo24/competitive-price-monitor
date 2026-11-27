import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { parseCsv } from './csv'
import { csvCell, toCsv, withoutTextMark } from './write'

describe('csvCell', () => {
  it('writes plain text and numbers as they are', () => {
    expect(csvCell('Energizer MAX AA')).toBe('Energizer MAX AA')
    expect(csvCell(12)).toBe('12')
    expect(csvCell('18.99')).toBe('18.99')
    expect(csvCell(null)).toBe('')
  })

  it('quotes a cell with a comma, a quote, a line break or outer spaces', () => {
    expect(csvCell('AA, 8-pack')).toBe('"AA, 8-pack"')
    expect(csvCell('the "long life" cell')).toBe('"the ""long life"" cell"')
    expect(csvCell('two\nlines')).toBe('"two\nlines"')
    expect(csvCell(' padded ')).toBe('" padded "')
  })

  it('keeps text from a page from running as a spreadsheet formula', () => {
    expect(csvCell('=HYPERLINK("http://example.invalid","AA")')).toBe('"\'=HYPERLINK(""http://example.invalid"",""AA"")"')
    expect(csvCell('+1 free')).toBe("'+1 free")
    expect(csvCell('-cheap')).toBe("'-cheap")
    expect(csvCell('@cmd')).toBe("'@cmd")
    expect(csvCell('\tTab first')).toBe("'\tTab first")
  })

  it('marks a formula hidden behind leading spaces, and one written with full-width signs', () => {
    expect(csvCell(' =1+1')).toBe("' =1+1")
    expect(csvCell('\n=1+1')).toBe('"\'\n=1+1"')
    expect(csvCell('＝1+1')).toBe("'＝1+1")
    expect(csvCell('＋1')).toBe("'＋1")
    expect(csvCell('－1')).toBe("'－1")
    expect(csvCell('＠cmd')).toBe("'＠cmd")
  })

  it('quotes a cell with a semicolon, which some spreadsheets take as the end of a cell', () => {
    expect(csvCell('AA;=1+1')).toBe('"AA;=1+1"')
  })

  it('leaves a negative amount a number', () => {
    expect(csvCell('-1.50')).toBe('-1.50')
    expect(csvCell(' -1.50')).toBe('" -1.50"')
    expect(csvCell(-150)).toBe('-150')
  })
})

describe('withoutTextMark', () => {
  it('gives back the text a marked cell stood for, and leaves other text alone', () => {
    expect(withoutTextMark("'+1234")).toBe('+1234')
    expect(withoutTextMark("' =1+1")).toBe(' =1+1')
    expect(withoutTextMark("'quoted'")).toBe("'quoted'")
    expect(withoutTextMark('SIM-0001')).toBe('SIM-0001')
    // A plain number is never marked, so this apostrophe is the text's own.
    expect(withoutTextMark("'-1.50")).toBe("'-1.50")
    expect(withoutTextMark('')).toBe('')
  })

  it('keeps an apostrophe that is the text’s own, even before something that reads as a formula', () => {
    // Written as it stands, "'=A" would read back as "=A": it is marked once more, so the reader takes one mark off and no more.
    expect(csvCell("'=A")).toBe("''=A")
    expect(withoutTextMark("''=A")).toBe("'=A")
    expect(csvCell("''+1x")).toBe("'''+1x")
    expect(withoutTextMark("'''+1x")).toBe("''+1x")
    // An apostrophe before plain text is nobody's mark, and stays single.
    expect(csvCell("'Tis the season")).toBe("'Tis the season")
    expect(withoutTextMark("'Tis the season")).toBe("'Tis the season")
  })

  const TEXT_WITH_MARKS = fc.oneof(fc.string(), fc.tuple(fc.constantFrom("'", "''", " '", "'\t"), fc.constantFrom('=', '+', '-', '@', '＝', ''), fc.string()).map((parts) => parts.join('')))

  it('undoes the mark of any text, apostrophes of its own included', () => {
    fc.assert(
      fc.property(TEXT_WITH_MARKS, (text) => {
        const parsed = parseCsv(toCsv([[text, 'x']]))
        expect(parsed.ok && withoutTextMark(parsed.records[0].fields[0])).toBe(text)
      }),
    )
  })
})

describe('toCsv', () => {
  it('writes one line per row and ends with a line break', () => {
    expect(toCsv([['item', 'price'], ['A, B', '1.00']])).toBe('item,price\n"A, B",1.00\n')
    expect(toCsv([])).toBe('')
  })

  it('is read back unchanged by the reader once the text marks are undone, whatever the text', () => {
    fc.assert(
      fc.property(fc.array(fc.array(fc.string(), { minLength: 2, maxLength: 4 }), { minLength: 1, maxLength: 5 }), (rows) => {
        const parsed = parseCsv(toCsv(rows))
        expect(parsed.ok && parsed.records.map((record) => record.fields.map(withoutTextMark))).toEqual(rows)
      }),
    )
  })

  it('writes text that needs no mark exactly as the reader gives it back', () => {
    const unmarked = fc.string().filter((text) => !/^[\t\r']/.test(text) && !/^[=+\-@＝＋－＠]/.test(text.trimStart()))
    fc.assert(
      fc.property(fc.array(fc.array(unmarked, { minLength: 2, maxLength: 4 }), { minLength: 1, maxLength: 5 }), (rows) => {
        const parsed = parseCsv(toCsv(rows))
        expect(parsed.ok && parsed.records.map((record) => [...record.fields])).toEqual(rows)
      }),
    )
  })
})
