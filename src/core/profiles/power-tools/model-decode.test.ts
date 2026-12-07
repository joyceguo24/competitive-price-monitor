import { describe, expect, it } from 'vitest'
import { decodeModel, type ModelDecoded } from './model-decode'

const NOTHING: ModelDecoded = { kinds: [], contents: null, batteries: null, packCount: null, voltage: null }
const decoded = (facts: Partial<ModelDecoded>): ModelDecoded => ({ ...NOTHING, ...facts })

describe('decodeModel, Milwaukee', () => {
  it.each([
    ['2904-20', decoded({ contents: 'tool_only', batteries: 0 })],
    ['2904-22', decoded({ contents: 'kit', batteries: 2 })],
    ['2457-21', decoded({ contents: 'kit', batteries: 1 })],
    ['2767-22GG', decoded({ contents: 'kit', batteries: 2 })],
    ['2420-21XC', decoded({ contents: 'kit', batteries: 1 })],
    // A combo kit's second digit counts its tools, not its batteries.
    ['2997-27', decoded({ contents: 'kit' })],
    ['3697-22', decoded({ contents: 'kit', batteries: 2 })],
    [' 2853-20 ', decoded({ contents: 'tool_only', batteries: 0 })],
  ] as const)('reads the kit suffix of %s', (model, expected) => {
    expect(decodeModel('milwaukee', model)).toEqual(expected)
  })

  it.each([
    ['48-11-1850', decoded({ kinds: ['battery'], voltage: '18_20v' })],
    ['48-11-1852', decoded({ kinds: ['battery'], voltage: '18_20v' })],
    ['48-11-2460', decoded({ kinds: ['battery'], voltage: '12v' })],
    ['48-11-2131', decoded({ kinds: ['battery'] })],
    ['48-59-1812', decoded({ kinds: ['charger', 'battery_starter_kit'] })],
    ['48-59-1850', decoded({ kinds: ['charger', 'battery_starter_kit'] })],
  ] as const)('reads the battery and charger family of %s', (model, expected) => {
    expect(decodeModel('milwaukee', model)).toEqual(expected)
  })

  it('reads the corded ranges, whose suffix is not a battery count', () => {
    expect(decodeModel('milwaukee', '6390-21')).toEqual(decoded({ voltage: 'corded' }))
    expect(decodeModel('milwaukee', '5376-20')).toEqual(decoded({ voltage: 'corded' }))
  })

  it.each(['0882-20', '0234-6', '48-22-8424', '49-56-0010', '204B-21S', 'MXF301-2CP', ''])('says nothing about %j', (model) => {
    expect(decodeModel('milwaukee', model)).toEqual(NOTHING)
  })
})

describe('decodeModel, DeWalt', () => {
  it.each([
    ['DCD791D2', decoded({ contents: 'kit', batteries: 2 })],
    ['DCD791B', decoded({ contents: 'tool_only', batteries: 0 })],
    ['DCF899HB', decoded({ contents: 'tool_only', batteries: 0 })],
    ['DCN21PLB', decoded({ contents: 'tool_only', batteries: 0 })],
    ['DCN45RND1', decoded({ contents: 'kit', batteries: 1 })],
    ['DCF899HP2', decoded({ contents: 'kit', batteries: 2 })],
    ['DCD800E2T', decoded({ contents: 'kit', batteries: 2 })],
    ['dcf887m2', decoded({ contents: 'kit', batteries: 2 })],
    ['DCK2100D1M1', decoded({ kinds: ['combo_kit'], contents: 'kit', batteries: 2 })],
    ['DCK240C2', decoded({ kinds: ['combo_kit'], contents: 'kit', batteries: 2 })],
  ] as const)('reads the kit suffix of %s', (model, expected) => {
    expect(decodeModel('dewalt', model)).toEqual(expected)
  })

  it.each([
    ['DCB205', decoded({ kinds: ['battery'], voltage: '18_20v', packCount: 1 })],
    ['DCB205-2', decoded({ kinds: ['battery'], voltage: '18_20v', packCount: 2 })],
    ['DCB609', decoded({ kinds: ['battery'], voltage: 'multi_voltage', packCount: 1 })],
    ['DCB124', decoded({ kinds: ['battery'], voltage: '12v', packCount: 1 })],
    ['DCBP034', decoded({ kinds: ['battery'], voltage: '18_20v', packCount: 1 })],
    ['DCB205CK', decoded({ kinds: ['battery_starter_kit'], voltage: '18_20v' })],
    ['DCBP034C', decoded({ kinds: ['battery_starter_kit'], voltage: '18_20v' })],
    ['DCB205-2CK', decoded({ kinds: ['battery_starter_kit'], voltage: '18_20v', batteries: 2 })],
    ['DCB205BT', decoded({ kinds: ['battery'], voltage: '18_20v' })],
    ['DCB115', decoded({ kinds: ['charger'] })],
    ['DCB1112', decoded({ kinds: ['charger'] })],
  ] as const)('reads the battery and charger family of %s', (model, expected) => {
    expect(decodeModel('dewalt', model)).toEqual(expected)
  })

  it.each(['DWE575SB', 'DW735', 'D25263K', 'DWS779', 'DWD210G', 'DWP611'])('reads %s as corded', (model) => {
    expect(decodeModel('dewalt', model)).toEqual(decoded({ voltage: 'corded' }))
  })

  it.each(['DCL050', 'DCB2108', 'DCB132', 'DW3106', 'DWST08050', 'DWMT70773', 'DXV10P', 'DCD 791'])('says nothing about %j', (model) => {
    expect(decodeModel('dewalt', model)).toEqual(NOTHING)
  })
})

describe('decodeModel, other brands', () => {
  it('says nothing for another brand, no brand or no model number', () => {
    expect(decodeModel('makita', 'XFD131')).toEqual(NOTHING)
    expect(decodeModel(null, '2904-22')).toEqual(NOTHING)
    expect(decodeModel('dewalt', null)).toEqual(NOTHING)
    expect(decodeModel('constructor', '2904-22')).toEqual(NOTHING)
  })
})
