import { describe, expect, it } from 'vitest'
import { voltageFromPowerSource, voltageFromSpecValue, voltageFromWords, voltageOfLine } from './voltage'
import { wordsOf } from './words'

const voltageOf = (title: string, kind = 'drill_driver') => voltageFromWords(wordsOf(title), kind)

describe('voltageFromWords', () => {
  it.each([
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless 1/2 in. Hammer Drill/Driver (Tool-Only)', '18_20v'],
    ['Milwaukee M18 FUEL 1/2 in. Hammer Drill/Driver Bare Tool', '18_20v'],
    ['20V MAX XR Cordless Brushless 1/2 in. Drill/Driver (Tool Only)', '18_20v'],
    ['20-Volt MAX Cordless Jig Saw', '18_20v'],
    ['M12 FUEL 3/8 in. Ratchet', '12v'],
    ['12V MAX Cordless Screwdriver', '12v'],
    ['FLEXVOLT 60V MAX Brushless 7-1/4 in. Circular Saw', '40_60v'],
    ['FLEXVOLT 12 in. 120V MAX Double Bevel Miter Saw Kit', '40_60v'],
    ['40V Brushless Cordless Drill', '40_60v'],
    ['M18 FUEL 1/2 in. HTIW + M12 3/8 in. Ratchet Kit', 'multi_voltage'],
    ['DEWALT 12V/20V MAX Compact Task Light Tool Only', 'multi_voltage'],
    ['M4 4V Lithium-Ion Screwdriver', 'other'],
    ['MX FUEL Cut-Off Saw', 'other'],
    ['DEWALT 18/20V MAX Cordless/Corded Wet-Dry Vacuum', '18_20v'],
    ['DEWALT 20V MAX Corded/Cordless Air Inflator', '18_20v'],
    ['15 Amp Corded 7-1/4 in. Circular Saw', 'corded'],
    ['Milwaukee 15.0 Amp SUPER SAWZALL Corded Reciprocating Saw', 'corded'],
    ['DEWALT 13 Amp 4-1/2 in. High Performance AC/DC Grinder', 'corded'],
    ['DEWALT 12.0 Amp Electric Reciprocating Saw', 'corded'],
    ['120V Corded Shop Light', 'corded'],
    ['DEWALT 20V MAX Brushless Hammer Drill/Driver w/ FLEXVOLT ADVANTAGE', '18_20v'],
    ['DEWALT 7-1/4 in. Lightweight Circular Saw', null],
    ['DEWALT FLEXVOLT Cordless Hammerdrill & Impact Driver Kit', null],
  ] as const)('%j -> %s', (title, expected) => {
    expect(voltageOf(title)).toBe(expected)
  })

  it('reads a battery pack or charger rated at several voltages as multi-voltage', () => {
    expect(voltageOf('FLEXVOLT 20V/60V MAX 9.0Ah Battery Pack', 'battery')).toBe('multi_voltage')
    expect(voltageOf('DEWALT 20/60V MAX FLEXVOLT 9.0 Ah Battery', 'battery')).toBe('multi_voltage')
    expect(voltageOf('DEWALT 12/20V MAX Charger', 'charger')).toBe('multi_voltage')
    expect(voltageOf('M18 and M12 12-Volt/18-Volt Multi-Voltage Battery Charger', 'charger')).toBe('multi_voltage')
    expect(voltageOf('DEWALT 7.2V-18V NiCd/NiMH/Li-Ion Battery Charger', 'charger')).toBe('multi_voltage')
  })

  it('does not read a charger\'s or a battery\'s amps as a corded tool', () => {
    expect(voltageOf('DEWALT 12A Fast Charger', 'charger')).toBeNull()
    expect(voltageOf('20V MAX 6 Amp Fast Charger', 'charger')).toBe('18_20v')
    expect(voltageOf('5.0 Amp Hour Battery', 'battery')).toBeNull()
  })
})

describe('voltageOfLine', () => {
  it.each([
    ['m18_fuel', 'drill_driver', '18_20v'],
    ['m18_forge', 'battery', '18_20v'],
    ['m12', 'drill_driver', '12v'],
    ['20v_max_atomic', 'drill_driver', '18_20v'],
    ['powerstack', 'battery', '18_20v'],
    ['12v_max_xtreme', 'drill_driver', '12v'],
    // A tool's title saying only "FLEXVOLT" may be a 20V MAX kit sold with a FLEXVOLT pack.
    ['flexvolt', 'drill_driver', null],
    ['flexvolt', 'battery', 'multi_voltage'],
    ['flexvolt', 'charger', 'multi_voltage'],
    ['mx_fuel', 'drill_driver', 'other'],
  ] as const)('%s on a %s -> %s', (line, kind, expected) => {
    expect(voltageOfLine(line, kind)).toBe(expected)
  })

  it('says nothing without a line or for a line it does not know', () => {
    expect(voltageOfLine(null, 'drill_driver')).toBeNull()
    expect(voltageOfLine('lxt', 'drill_driver')).toBeNull()
    expect(voltageOfLine('toString', 'drill_driver')).toBeNull()
  })
})

describe('voltageFromSpecValue', () => {
  it.each([
    ['18', '18_20v'],
    ['20 V', '18_20v'],
    ['12', '12v'],
    ['60', '40_60v'],
    ['20/60', 'multi_voltage'],
    ['120', 'corded'],
    ['Not Applicable', null],
  ] as const)('%j -> %s', (value, expected) => {
    expect(voltageFromSpecValue(value)).toBe(expected)
  })
})

describe('voltageFromPowerSource', () => {
  it('reads a corded power source, and nothing from a battery one', () => {
    expect(voltageFromPowerSource('Corded Electric')).toBe('corded')
    expect(voltageFromPowerSource('Battery Powered')).toBeNull()
    expect(voltageFromPowerSource('Cordless')).toBeNull()
  })
})
