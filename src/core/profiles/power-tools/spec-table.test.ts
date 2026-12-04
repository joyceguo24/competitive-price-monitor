import { describe, expect, it } from 'vitest'
import { readToolSpecTable } from './spec-table'

const NO_FACTS = {
  kind: null,
  voltage: null,
  contents: null,
  batteriesIncluded: null,
  ampHours: null,
  packCount: null,
  brushless: null,
  chuckOrDriveSize: null,
}

describe('readToolSpecTable', () => {
  it('reads the rows of a Home Depot table for a bare tool', () => {
    const facts = readToolSpecTable({
      'Tool Type': 'Hammer Drill',
      'Tools Product Type': 'Power Tool',
      'Voltage (V)': '18',
      'Number of Batteries Included': '0',
      'Motor Type': 'Brushless',
      'Chuck Size (in.)': '1/2',
      Returnable: '90-Day',
    })
    expect(facts).toEqual({ ...NO_FACTS, kind: 'hammer_drill', voltage: '18_20v', contents: 'tool_only', batteriesIncluded: 0, brushless: true, chuckOrDriveSize: '1/2 in.' })
  })

  it('reads a kit from its battery count, its "Included" row or its product type', () => {
    expect(readToolSpecTable({ 'Number of Batteries Included': '2', 'Battery Amp Hours': '5.0' })).toMatchObject({ contents: 'kit', batteriesIncluded: 2, ampHours: 5 })
    expect(readToolSpecTable({ Included: '(2) M18 REDLITHIUM XC5.0 Batteries, Charger, Contractor Bag' }).contents).toBe('kit')
    expect(readToolSpecTable({ Included: 'Belt Clip, Bit Holder' }).contents).toBeNull()
    expect(readToolSpecTable({ 'Battery/Charger': 'No Battery/Charger Included' }).contents).toBe('tool_only')
    expect(readToolSpecTable({ 'Battery/Charger': 'Battery & Charger Included' }).contents).toBe('kit')
    expect(readToolSpecTable({ 'Battery/Charger': 'Varies', 'Tools Product Type': 'Power Tool Kit' }).contents).toBe('kit')
    expect(readToolSpecTable({ 'Tools Product Type': 'Power Tool Kit' }).contents).toBe('kit')
    expect(readToolSpecTable({ 'Tools Product Type': 'Combo Kit' })).toMatchObject({ kind: 'combo_kit', contents: 'kit' })
  })

  it('reads a battery pack and a corded tool', () => {
    expect(readToolSpecTable({ 'Tool Type': 'Battery', 'Voltage (V)': '20/60', 'Battery Amp Hours': '9 Ah', 'Package Quantity': '2' })).toMatchObject({
      kind: 'battery',
      voltage: 'multi_voltage',
      ampHours: 9,
      packCount: 2,
    })
    expect(readToolSpecTable({ 'Power Source': 'Corded Electric', 'Motor Type': 'Brushed', 'Drive Size (in.)': '3/8 in' })).toMatchObject({
      voltage: 'corded',
      brushless: false,
      chuckOrDriveSize: '3/8 in.',
    })
    expect(readToolSpecTable({ 'Voltage (V)': '120', 'Power Source': 'Corded Electric' }).voltage).toBe('corded')
  })

  it('gives no facts for a missing table, missing rows or unreadable values', () => {
    expect(readToolSpecTable(null)).toEqual(NO_FACTS)
    expect(readToolSpecTable({ Returnable: '90-Day' })).toEqual(NO_FACTS)
    expect(
      readToolSpecTable({ 'Tool Type': 'Power Tool', 'Voltage (V)': 'N/A', 'Number of Batteries Included': 'Varies', 'Package Quantity': '0', 'Motor Type': 'AC', 'Chuck Size (in.)': ' ' }),
    ).toEqual(NO_FACTS)
  })

  it('keeps a size row it cannot tidy as it was written', () => {
    expect(readToolSpecTable({ 'Chuck Size (in.)': 'Keyless 1/2' }).chuckOrDriveSize).toBe('Keyless 1/2')
  })
})
