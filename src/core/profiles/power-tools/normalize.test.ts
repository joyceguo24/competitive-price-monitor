import type { NormalizeInput } from '@/core/normalize/types'
import { describe, expect, it } from 'vitest'
import { MAX_TITLE_LENGTH, normalizePowerTool } from './normalize'

const input = (overrides: Partial<NormalizeInput>): NormalizeInput => ({
  title: 'M18 FUEL 18V Lithium-Ion Brushless Cordless 1/2 in. Hammer Drill/Driver (Tool-Only)',
  brandRaw: 'Milwaukee',
  modelRaw: '2904-20',
  specifications: null,
  packQuantity: null,
  ...overrides,
})

describe('normalizePowerTool, a complete record', () => {
  it('reads a Home Depot bare tool from its title and model number', () => {
    const result = normalizePowerTool(input({}))
    expect(result).toEqual({
      attributes: {
        schema_version: 2,
        profile: 'power_tools',
        size: { value: 'hammer_drill', source: 'title', conflict: null },
        chemistry: { value: '18_20v', source: 'title', conflict: null },
        rechargeable: { value: 'tool_only', source: 'title', conflict: null },
        pack_count: { value: 1, source: 'size_code', conflict: null },
        brand: { value: 'milwaukee', source: 'structured_data', is_known: true },
        product_line: { value: 'm18_fuel', source: 'title' },
        performance_tier: 'premium',
        capacity_mah: { value: null, source: 'none' },
        is_multi_size: false,
        attribute_conflict: false,
        details: { brushless: 'yes', chuck_or_drive_size: '1/2 in.', batteries_included: '0' },
      },
      brandNorm: 'milwaukee',
      modelNorm: '290420',
      packCount: 1,
      inScope: true,
      scopeReason: null,
      attributesComplete: true,
    })
  })

  it('reads a Fleet Farm kit, taking the batteries from the model number', () => {
    const result = normalizePowerTool(input({ title: 'Milwaukee M18 FUEL 1/2 in. Hammer Drill/Driver Kit', modelRaw: '2904-22' }))
    expect(result.attributes.rechargeable).toEqual({ value: 'kit', source: 'title', conflict: null })
    expect(result.attributes.details).toEqual({ chuck_or_drive_size: '1/2 in.', batteries_included: '2' })
    expect(result.attributesComplete).toBe(true)
  })

  it('reads a DeWalt bare tool and its line', () => {
    const result = normalizePowerTool(input({ title: '20V MAX XR Cordless Brushless 1/2 in. Drill/Driver (Tool Only)', brandRaw: 'DEWALT', modelRaw: 'DCD791B' }))
    expect(result.attributes).toMatchObject({
      size: { value: 'drill_driver' },
      chemistry: { value: '18_20v' },
      rechargeable: { value: 'tool_only', conflict: null },
      product_line: { value: '20v_max_xr', source: 'title' },
      performance_tier: 'premium',
    })
    expect(result.modelNorm).toBe('DCD791B')
  })

  it('reads a combo kit as several kinds sold as one', () => {
    const title = 'M18 FUEL 18V Lithium-Ion Brushless Cordless Hammer Drill and Impact Driver Combo Kit (2-Tool) with 2 Batteries'
    const result = normalizePowerTool(input({ title, modelRaw: '3697-22' }))
    expect(result.attributes).toMatchObject({ size: { value: 'combo_kit' }, rechargeable: { value: 'kit' }, is_multi_size: true, details: { tool_count: '2', batteries_included: '2' } })
    expect(result.attributesComplete).toBe(true)
  })

  it('reads a corded tool as bare, whatever its title calls a kit', () => {
    const result = normalizePowerTool(input({ title: '11 Amp Corded SAWZALL Reciprocating Saw Kit with Hard Case', modelRaw: '6519-31' }))
    expect(result.attributes).toMatchObject({
      size: { value: 'reciprocating_saw' },
      chemistry: { value: 'corded', source: 'title', conflict: null },
      rechargeable: { value: 'tool_only', source: 'chemistry', conflict: null },
    })
    expect(result.inScope).toBe(true)
    const vague = normalizePowerTool(input({ title: 'DEWALT 7-1/4 in. Lightweight Circular Saw', brandRaw: 'DEWALT', modelRaw: 'DWE575' }))
    expect(vague.attributes.chemistry).toEqual({ value: 'corded', source: 'model_decode', conflict: null })
    expect(vague.attributes.details).toEqual({ blade_size: '7-1/4 in.' })
  })
})

describe('normalizePowerTool, battery packs, starter kits and chargers', () => {
  it('reads a pack by its capacity and counts the packs', () => {
    const result = normalizePowerTool(input({ title: 'M18 18V Lithium-Ion XC Extended Capacity 5.0Ah Battery Pack (2-Pack)', modelRaw: '48-11-1852' }))
    expect(result.attributes).toMatchObject({
      size: { value: 'battery', source: 'title', conflict: null },
      chemistry: { value: '18_20v', source: 'title', conflict: null },
      rechargeable: { value: '5_0ah', source: 'title', conflict: null },
      pack_count: { value: 2, source: 'title', conflict: null },
      product_line: { value: 'm18' },
      details: { amp_hours: '5.0 Ah' },
    })
    expect(result.attributesComplete).toBe(true)
  })

  it('takes a single DeWalt pack from its model number, and assumes one Milwaukee pack nobody counted', () => {
    const dewalt = normalizePowerTool(input({ title: '20V MAX XR Premium Lithium-Ion 5.0Ah Battery Pack', brandRaw: 'DEWALT', modelRaw: 'DCB205' }))
    expect(dewalt.attributes.pack_count).toEqual({ value: 1, source: 'model_decode', conflict: null })
    const milwaukee = normalizePowerTool(input({ title: 'Milwaukee M18 REDLITHIUM XC 5.0 Ah Extended Capacity Battery Pack', modelRaw: '48-11-1850' }))
    expect(milwaukee.attributes.pack_count).toEqual({ value: 1, source: 'assumed_single', conflict: null })
  })

  it('reads a Milwaukee pack rated without "Ah"', () => {
    const result = normalizePowerTool(input({ title: 'Milwaukee M12 REDLITHIUM 3.0 Compact Battery Pack', modelRaw: null }))
    expect(result.attributes).toMatchObject({ rechargeable: { value: '3_0ah', source: 'title' }, details: { amp_hours: '3.0 Ah' } })
  })

  it('reads a FLEXVOLT pack as serving two classes, from the line when the title names no voltage', () => {
    const result = normalizePowerTool(input({ title: 'DEWALT FLEXVOLT 9.0 Ah Battery', brandRaw: 'DEWALT', modelRaw: null }))
    expect(result.attributes.chemistry).toEqual({ value: 'multi_voltage', source: 'product_line', conflict: null })
  })

  it('reads a starter kit, its pack count as one kit and its batteries as a detail', () => {
    const result = normalizePowerTool(input({ title: 'M18 18V Lithium-Ion XC Starter Kit with 5.0Ah Battery and Charger', modelRaw: '48-59-1850' }))
    expect(result.attributes).toMatchObject({
      size: { value: 'battery_starter_kit', conflict: null },
      rechargeable: { value: '5_0ah' },
      pack_count: { value: 1, source: 'size_code' },
      details: { amp_hours: '5.0 Ah', batteries_included: '1' },
    })
    const twoPacks = normalizePowerTool(input({ title: 'DEWALT 20V MAX POWERSTACK 5Ah Starter Kit - 2 Pk', brandRaw: 'DEWALT', modelRaw: null }))
    expect(twoPacks.attributes).toMatchObject({ pack_count: { value: 1 }, product_line: { value: 'powerstack' }, details: { batteries_included: '2' } })
  })

  it('reads a charger by its ports, without reading its first platform as its class', () => {
    const result = normalizePowerTool(input({ title: 'M18 and M12 12-Volt/18-Volt Lithium-Ion Multi-Voltage Battery Charger', modelRaw: '48-59-1812' }))
    expect(result.attributes).toMatchObject({
      size: { value: 'charger', conflict: null },
      chemistry: { value: 'multi_voltage', source: 'title', conflict: null },
      rechargeable: { value: 'single_port', source: 'title' },
      attribute_conflict: false,
    })
    expect(result.attributesComplete).toBe(true)
  })
})

describe('normalizePowerTool, precedence and conflicts', () => {
  const SPEC = { 'Tool Type': 'Hammer Drill', 'Voltage (V)': '18', 'Number of Batteries Included': '0', 'Package Quantity': '1' }

  it('prefers the specification table and flags a disagreement', () => {
    const agreeing = normalizePowerTool(input({ specifications: SPEC }))
    expect(agreeing.attributes).toMatchObject({ size: { source: 'spec_table' }, chemistry: { source: 'spec_table' }, rechargeable: { source: 'spec_table' }, pack_count: { value: 1, source: 'spec_table' } })
    expect(agreeing.attributes.attribute_conflict).toBe(false)

    const disagreeing = normalizePowerTool(input({ specifications: { ...SPEC, 'Voltage (V)': '12' } }))
    expect(disagreeing.attributes.chemistry).toEqual({ value: '12v', source: 'spec_table', conflict: { value: '18_20v', source: 'title' } })
    expect(disagreeing.attributes.attribute_conflict).toBe(true)
  })

  it('takes the kind from the table when the title names none', () => {
    const result = normalizePowerTool(input({ title: 'M18 FUEL Gen 4 Tool', specifications: { 'Tool Type': 'Impact Driver' } }))
    expect(result.attributes.size).toEqual({ value: 'impact_driver', source: 'spec_table', conflict: null })
    expect(result.inScope).toBe(true)
  })

  it('flags a model number that disagrees with the title, without using it', () => {
    const result = normalizePowerTool(input({ modelRaw: '2904-22' }))
    expect(result.attributes.rechargeable).toEqual({ value: 'tool_only', source: 'title', conflict: { value: 'kit', source: 'model_decode' } })
    expect(result.attributes.attribute_conflict).toBe(true)
    const wrongFamily = normalizePowerTool(input({ title: 'M18 FUEL Hammer Drill/Driver Kit', modelRaw: '48-59-1850' }))
    expect(wrongFamily.attributes.size.conflict).toEqual({ value: 'charger', source: 'model_decode' })
  })

  it('records a title whose several counts all differ from the stated one, and reads none from them alone', () => {
    const title = 'M18 REDLITHIUM XC5.0 Battery (2-Pack), 3 Pk'
    expect(normalizePowerTool(input({ title, modelRaw: null, packQuantity: 4 })).attributes.pack_count).toEqual({ value: 4, source: 'structured_data', conflict: { value: 3, source: 'title' } })
    expect(normalizePowerTool(input({ title, modelRaw: null, packQuantity: 2 })).attributes.pack_count).toEqual({ value: 2, source: 'structured_data', conflict: null })
    const unread = normalizePowerTool(input({ title, modelRaw: null }))
    expect(unread.attributes.pack_count).toEqual({ value: null, source: 'none', conflict: null })
    expect(unread.attributesComplete).toBe(false)
  })

  it('prefers the table\'s capacity for a pack, and records the title\'s when they differ', () => {
    const result = normalizePowerTool(input({ title: 'M18 REDLITHIUM XC5.0 Battery Pack', modelRaw: null, specifications: { 'Battery Amp Hours': '6' } }))
    expect(result.attributes.rechargeable).toEqual({ value: '6_0ah', source: 'spec_table', conflict: { value: '5_0ah', source: 'title' } })
    expect(result.attributes.details.amp_hours).toBe('6.0 Ah')
    expect(result.attributes.attribute_conflict).toBe(true)
  })

  it('counts a battery listing\'s packs from the table\'s battery count', () => {
    const result = normalizePowerTool(input({ title: 'M18 REDLITHIUM XC5.0 Battery Pack', modelRaw: null, specifications: { 'Number of Batteries Included': '2' } }))
    expect(result.attributes.pack_count).toEqual({ value: 2, source: 'spec_table', conflict: null })
  })
})

describe('normalizePowerTool, scope and gaps', () => {
  it('sets aside what is not compared', () => {
    const jacket = normalizePowerTool(input({ title: 'M12 12V Lithium-Ion Cordless Heated TOUGHSHELL Jacket Kit', modelRaw: '204B-21M' }))
    expect(jacket).toMatchObject({ inScope: false, scopeReason: 'apparel' })
    const wrench = normalizePowerTool(input({ title: 'DEWALT 1/2 in. Impact Wrench w/ Detent Pin Anvil', brandRaw: 'DEWALT', modelRaw: 'DW292' }))
    expect(wrench).toMatchObject({ inScope: true, attributes: { chemistry: { value: 'corded', source: 'model_decode' } } })
  })

  it('keeps a tool it cannot complete in scope, with what it could not read unknown', () => {
    const light = normalizePowerTool(input({ title: 'Milwaukee M18 Stick Light', modelRaw: null }))
    expect(light).toMatchObject({ inScope: true, attributesComplete: false, attributes: { size: { value: 'light' }, rechargeable: { value: 'unknown', source: 'none' } } })
    const other = normalizePowerTool(input({ title: 'M18 18V Lithium-Ion Cordless Transfer Pump (Tool-Only)', modelRaw: '2771-20' }))
    expect(other).toMatchObject({ inScope: true, attributesComplete: false, attributes: { size: { value: 'other' }, pack_count: { value: 1, source: 'size_code' } } })
    const nothing = normalizePowerTool(input({ title: 'Mystery Product', brandRaw: null, modelRaw: null }))
    expect(nothing).toMatchObject({ inScope: true, brandNorm: null, modelNorm: null, attributes: { size: { value: 'unknown' }, pack_count: { value: 1, source: 'assumed_single' } } })
  })

  it('reads a light on a platform its model number names', () => {
    const light = normalizePowerTool(input({ title: 'Milwaukee ROVER LED Flood Light', modelRaw: '2366-20' }))
    expect(light).toMatchObject({ inScope: true, attributes: { rechargeable: { value: 'tool_only', source: 'model_decode' } } })
  })

  it('reads only the first part of an overlong title', () => {
    const result = normalizePowerTool(input({ title: `${'x '.repeat(MAX_TITLE_LENGTH)}Hammer Drill` }))
    expect(result.attributes.size.value).toBe('unknown')
  })
})
