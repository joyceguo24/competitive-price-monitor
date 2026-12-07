import { describe, expect, it } from 'vitest'
import { readSpecTable } from './spec-table'

/** The rows of a Home Depot specification table for a BR30 LED bulb, in Home Depot's words. */
const BR30_SPEC = {
  'Bulb Shape Code': 'BR30',
  'Bulb Base Code': 'E26',
  'Color Temperature (K)': '5000',
  'Brightness (lumens)': '650',
  'Incandescent Equivalent Wattage (W)': '65',
  'Bulb Wattage (watts)': '7.2',
  Dimmable: 'Dimmable',
  'Package Quantity': '6',
  'Average Life (hours)': '15,000',
  'Bulb Type': 'LED',
  Returnable: '90-Day',
}

const NO_FACTS = {
  size: null,
  brightness: null,
  actualWatts: null,
  lumens: null,
  colour: null,
  kelvin: null,
  packCount: null,
  technology: null,
  dimmable: null,
  lifeHours: null,
  shapeCode: null,
}

describe('readSpecTable', () => {
  it('reads the bulb rows of a Home Depot table', () => {
    expect(readSpecTable(BR30_SPEC)).toEqual({
      size: { value: 'br30_e26', baseInferred: false, code: 'BR30' },
      brightness: '65w',
      actualWatts: 7.2,
      lumens: 650,
      colour: '5000k',
      kelvin: 5000,
      packCount: 6,
      technology: 'led',
      dimmable: 'yes',
      lifeHours: 15000,
      shapeCode: 'BR30',
    })
  })

  it('gives no facts for a missing table, missing rows or unreadable values', () => {
    expect(readSpecTable(null)).toEqual(NO_FACTS)
    expect(readSpecTable({ Returnable: '90-Day' })).toEqual(NO_FACTS)
    expect(
      readSpecTable({
        'Bulb Shape Code': 'Other',
        'Package Quantity': 'Varies',
        'Incandescent Equivalent Wattage (W)': 'N/A',
        'Brightness (lumens)': '0',
        'Color Temperature (K)': ' ',
        Dimmable: 'Maybe',
        'Average Life (hours)': 'Long',
      }),
    ).toEqual(NO_FACTS)
  })

  it('takes the usual base of a shape when the table has no base row, and says it did', () => {
    expect(readSpecTable({ 'Bulb Shape Code': 'A19' }).size).toEqual({ value: 'a19_e26', baseInferred: true, code: 'A19' })
    expect(readSpecTable({ 'Bulb Base Code': 'GU10' }).size).toEqual({ value: 'gu10', baseInferred: false, code: null })
    expect(readSpecTable({ 'Bulb Shape Code': 'B11', 'Bulb Base': 'Candelabra (E12)' }).size?.value).toBe('b_e12')
  })

  it('reads the actual wattage of an incandescent or halogen bulb as its brightness, and an LED bulb only as a detail', () => {
    expect(readSpecTable({ 'Bulb Type': 'Incandescent', 'Bulb Wattage (watts)': '60' })).toMatchObject({ brightness: '60w', actualWatts: 60 })
    expect(readSpecTable({ 'Bulb Type': 'Halogen', 'Wattage (watts)': '43.0' })).toMatchObject({ brightness: '43w', actualWatts: 43 })
    expect(readSpecTable({ 'Bulb Type': 'LED', 'Bulb Wattage (watts)': '9' })).toMatchObject({ brightness: null, actualWatts: 9 })
    expect(readSpecTable({ 'Bulb Wattage (watts)': '60' })).toMatchObject({ brightness: null, actualWatts: 60 })
  })

  it('reads a three-way equivalent and row names whatever their case', () => {
    expect(readSpecTable({ 'INCANDESCENT EQUIVALENT WATTAGE (W)': '30/70/100' }).brightness).toBe('30_70_100w')
    expect(readSpecTable({ 'package quantity': '2.0', dimmable: 'Non-Dimmable' })).toMatchObject({ packCount: 2, dimmable: 'no' })
    expect(readSpecTable({ Dimmable: 'Yes' }).dimmable).toBe('yes')
    expect(readSpecTable({ Dimmable: 'No' }).dimmable).toBe('no')
  })

  it('reads a colour word or a tunable light from the colour rows', () => {
    expect(readSpecTable({ 'Light Color': 'Soft White' })).toMatchObject({ colour: '2700k', kelvin: null })
    expect(readSpecTable({ 'Color Temperature (K)': 'Tunable White' }).colour).toBe('tunable')
  })
})
