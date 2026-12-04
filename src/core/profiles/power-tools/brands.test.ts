import { describe, expect, it } from 'vitest'
import { TOOL_BRANDS, resolveToolBrand, resolveToolLine, toolBrandHasLines } from './brands'
import { wordsOf } from './words'

describe('resolveToolBrand', () => {
  it.each([
    ['DEWALT', 'dewalt'],
    ['DeWALT', 'dewalt'],
    ['Milwaukee', 'milwaukee'],
    ['Milwaukee Tool', 'milwaukee'],
    ['BLACK+DECKER', 'black-decker'],
    ['Metabo HPT', 'metabo-hpt'],
    ['RYOBI', 'ryobi'],
  ])('knows %j from the brand field', (brandRaw, key) => {
    expect(resolveToolBrand(brandRaw, '20V MAX Drill/Driver')).toEqual({ value: key, source: 'structured_data', is_known: true })
  })

  it('falls back to a known brand opening the title, and only there', () => {
    expect(resolveToolBrand(null, 'Milwaukee M18 FUEL 1/2 in. Hammer Drill/Driver Kit')).toEqual({ value: 'milwaukee', source: 'title', is_known: true })
    expect(resolveToolBrand('', 'DEWALT 20V MAX XR Drill/Driver Kit')).toEqual({ value: 'dewalt', source: 'title', is_known: true })
    expect(resolveToolBrand(null, 'Battery for Milwaukee M18 Tools')).toEqual({ value: null, source: 'none', is_known: false })
  })

  it('keeps a brand the dictionary lacks, cleaned up and marked unknown, and reads "Unbranded" as none', () => {
    expect(resolveToolBrand('Acme  Tools™', 'Drill')).toEqual({ value: 'acme tools', source: 'structured_data', is_known: false })
    expect(resolveToolBrand('Milwaukee Brewers', 'Fan Decals')).toEqual({ value: 'milwaukee brewers', source: 'structured_data', is_known: false })
    expect(resolveToolBrand('Unbranded', 'DEWALT 20V MAX Battery')).toEqual({ value: 'dewalt', source: 'title', is_known: true })
  })

  it('has no two brands sharing a key or a spelling', () => {
    const keys = TOOL_BRANDS.map((brand) => brand.key)
    const spellings = TOOL_BRANDS.flatMap((brand) => brand.aliases)
    expect(new Set(keys).size).toBe(keys.length)
    expect(new Set(spellings).size).toBe(spellings.length)
  })
})

describe('resolveToolLine', () => {
  it.each([
    ['milwaukee', 'M18 FUEL 1/2 in. Hammer Drill/Driver', 'm18_fuel', 'premium'],
    ['milwaukee', 'Milwaukee M18 8 in. FUEL HATCHET Pruning Saw', 'm18_fuel', 'premium'],
    ['milwaukee', 'M12 FUEL 3/8 in. Ratchet (Tool-Only)', 'm12_fuel', 'premium'],
    ['milwaukee', 'M18 FUEL 1/2 in. HTIW + M12 3/8 in. Ratchet Kit', 'm18_fuel', 'premium'],
    ['milwaukee', 'MX FUEL Carry-On Power Supply', 'mx_fuel', 'premium'],
    ['milwaukee', 'M18 18V Lithium-Ion Cordless Compact Drill/Driver', 'm18', 'standard'],
    ['milwaukee', 'M12 Cordless 3/8 in. Drill/Driver Kit', 'm12', 'standard'],
    ['milwaukee', 'M18 and M12 Rapid Charger', 'm18', 'standard'],
    ['dewalt', '20V MAX XR Cordless Brushless 1/2 in. Drill/Driver', '20v_max_xr', 'premium'],
    ['dewalt', 'ATOMIC 20V MAX Brushless 1/2 in. Drill/Driver Kit', '20v_max_atomic', 'unknown'],
    ['dewalt', 'FLEXVOLT 60V MAX Brushless 7-1/4 in. Circular Saw', 'flexvolt', 'premium'],
    ['dewalt', 'FLEXVOLT 12 in. 120V MAX Miter Saw Kit', 'flexvolt', 'premium'],
    ['dewalt', '60V MAX Brushless Cordless Grinder', 'flexvolt', 'premium'],
    ['dewalt', '20V MAX Brushless Hammer Drill/Driver w/ FLEXVOLT ADVANTAGE', '20v_max', 'standard'],
    ['dewalt', '20V MAX XR Hammer Drill/Driver w/ FLEXVOLT ADVANTAGE', '20v_max_xr', 'premium'],
    ['dewalt', '20V MAX Compact Hammer Drill Kit w/ POWERSTACK Battery', '20v_max', 'standard'],
    ['dewalt', '12V MAX XTREME 3/8 in. Drill/Driver Kit', '12v_max_xtreme', 'unknown'],
    ['dewalt', '12V MAX Cordless Screwdriver', '12v_max', 'standard'],
    ['dewalt', '12V/20V MAX Lithium Ion Battery Charger', '20v_max', 'standard'],
    ['dewalt', '20-Volt MAX Cordless Jig Saw', '20v_max', 'standard'],
  ] as const)('reads %s %j as %s', (brand, title, key, tier) => {
    expect(resolveToolLine(brand, wordsOf(title), 'drill_driver')).toEqual({ key, tier })
  })

  it('reads a battery line only on a battery pack or starter kit', () => {
    const forge = wordsOf('M18 REDLITHIUM FORGE XC8.0 Battery Pack')
    expect(resolveToolLine('milwaukee', forge, 'battery')).toEqual({ key: 'm18_forge', tier: 'premium' })
    expect(resolveToolLine('milwaukee', wordsOf('M18 REDLITHIUM HIGH OUTPUT XC6.0 Battery'), 'battery_starter_kit')).toEqual({ key: 'm18_high_output', tier: 'premium' })
    expect(resolveToolLine('milwaukee', wordsOf('M12 REDLITHIUM HIGH OUTPUT CP2.5 Battery'), 'battery')).toEqual({ key: 'm12_high_output', tier: 'premium' })
    expect(resolveToolLine('milwaukee', wordsOf('M18 FUEL 2-Tool Combo Kit w/ HIGH OUTPUT Batteries'), 'combo_kit')).toEqual({ key: 'm18_fuel', tier: 'premium' })
    expect(resolveToolLine('milwaukee', wordsOf('M18 Compact Drill Kit w/ HIGH OUTPUT Battery'), 'drill_driver')).toEqual({ key: 'm18', tier: 'standard' })
    expect(resolveToolLine('dewalt', wordsOf('20V MAX POWERSTACK 5Ah Battery'), 'battery')).toEqual({ key: 'powerstack', tier: 'unknown' })
  })

  it('says which brands have lines listed: only those count a product without one in a run report', () => {
    expect(toolBrandHasLines('milwaukee')).toBe(true)
    expect(toolBrandHasLines('dewalt')).toBe(true)
    expect(toolBrandHasLines('makita')).toBe(false)
    expect(toolBrandHasLines('acme tools')).toBe(false)
    expect(toolBrandHasLines(null)).toBe(false)
  })

  it('reads no line for a brand without lines, an unknown brand, or a title naming none', () => {
    expect(resolveToolLine('makita', wordsOf('18V LXT Drill'), 'drill_driver')).toBeNull()
    expect(resolveToolLine(null, wordsOf('M18 FUEL Drill'), 'drill_driver')).toBeNull()
    expect(resolveToolLine('dewalt', wordsOf('7-1/4 in. Lightweight Circular Saw'), 'circular_saw')).toBeNull()
  })
})
