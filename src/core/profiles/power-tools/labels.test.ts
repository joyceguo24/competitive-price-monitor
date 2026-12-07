import { describe, expect, it } from 'vitest'
import type { CategoryAttributes } from '../types'
import { POWER_TOOL_GROUPS, POWER_TOOL_LABELS, powerToolGroupOf } from './labels'
import { AMP_HOUR_CLASSES, BOX_CONTENTS, DETAIL_KEYS, SCOPE_REASONS, TOOL_KINDS, VOLTAGE_CLASSES } from './vocabulary'

const { value, scopeReason, detail } = POWER_TOOL_LABELS

describe('POWER_TOOL_LABELS', () => {
  it('names the category, its unit and its three keys', () => {
    expect(POWER_TOOL_LABELS).toMatchObject({ name: 'Power tools', unit: 'item', units: 'items', slots: { size: 'Tool', chemistry: 'Voltage class', rechargeable: 'Kit or bare tool' } })
  })

  it.each([
    ['size', 'drill_driver', 'Drill/driver'],
    ['size', 'miter_saw', 'Mitre saw'],
    ['size', 'battery_starter_kit', 'Battery and charger'],
    ['size', 'other', 'Other tool'],
    ['chemistry', '18_20v', '18–20 V'],
    ['chemistry', 'multi_voltage', 'Several voltages'],
    ['chemistry', 'corded', 'Corded'],
    ['chemistry', 'other', 'Other voltage'],
    ['rechargeable', 'tool_only', 'Tool only'],
    ['rechargeable', 'kit', 'Kit'],
    ['rechargeable', '5_0ah', '5.0 Ah'],
    ['rechargeable', '12_0ah', '12.0 Ah'],
    ['rechargeable', 'multi_port', 'Several ports'],
    ['rechargeable', 'other', 'Other'],
    ['size', 'unknown', 'Unknown'],
    ['chemistry', 'unknown', 'Unknown'],
  ] as const)('reads %s %s as %j', (slot, key, words) => {
    expect(value(slot, key)).toBe(words)
  })

  it('has words for every value of every key, and shows a value it does not know as it is', () => {
    const unread = [
      ...TOOL_KINDS.map((key) => value('size', key)),
      ...VOLTAGE_CLASSES.map((key) => value('chemistry', key)),
      ...BOX_CONTENTS.map((key) => value('rechargeable', key)),
    ].filter((words) => /_/.test(words) || words === 'Unknown')
    expect(unread).toEqual([])
    expect(AMP_HOUR_CLASSES.every((key) => /^\d+\.\d Ah$/.test(value('rechargeable', key)))).toBe(true)
    expect(value('size', 'chainsaw')).toBe('chainsaw')
    expect(value('chemistry', 'constructor')).toBe('constructor')
  })

  it('has words for every scope reason and detail, and shows one it does not know as it is', () => {
    expect(SCOPE_REASONS.map(scopeReason).filter((words) => words.includes('_'))).toEqual([])
    expect(scopeReason('outdoor_power')).toBe('Outdoor power equipment')
    expect(scopeReason('retired_reason')).toBe('retired_reason')
    expect(DETAIL_KEYS.map(detail).filter((words) => words.includes('_'))).toEqual([])
    expect(detail('amp_hours')).toBe('Amp-hours')
    expect(detail('lumens')).toBe('lumens')
    expect(detail('toString')).toBe('toString')
    expect(scopeReason('hasOwnProperty')).toBe('hasOwnProperty')
  })
})

const withSize = (size: string): CategoryAttributes => ({
  schema_version: 2,
  profile: 'power_tools',
  size: { value: size, source: 'title', conflict: null },
  chemistry: { value: '18_20v', source: 'title', conflict: null },
  rechargeable: { value: 'kit', source: 'title', conflict: null },
  pack_count: { value: 1, source: 'size_code', conflict: null },
  brand: { value: 'milwaukee', source: 'structured_data', is_known: true },
  product_line: { value: 'm18_fuel', source: 'title' },
  performance_tier: 'premium',
  capacity_mah: { value: null, source: 'none' },
  is_multi_size: false,
  attribute_conflict: false,
  details: {},
})

describe('groups', () => {
  it('lists the groups in display order, with distinct keys', () => {
    expect(POWER_TOOL_GROUPS.map((group) => group.label)).toEqual([
      'Drills and drivers',
      'Impact tools',
      'Saws and cutting tools',
      'Grinders and sanders',
      'Nailers and staplers',
      'Lights',
      'Other tools',
      'Combo kits',
      'Batteries and chargers',
    ])
    expect(new Set(POWER_TOOL_GROUPS.map((group) => group.key)).size).toBe(POWER_TOOL_GROUPS.length)
  })

  it.each([
    ['hammer_drill', 'drills_drivers'],
    ['impact_wrench', 'impact_tools'],
    ['oscillating_tool', 'saws'],
    ['polisher', 'grinders_sanders'],
    ['pin_nailer', 'nailers_staplers'],
    ['area_light', 'lights'],
    ['grease_gun', 'other_tools'],
    ['other', 'other_tools'],
    ['combo_kit', 'combo_kits'],
    ['battery_starter_kit', 'batteries_chargers'],
  ] as const)('puts %s in %s', (size, group) => {
    expect(powerToolGroupOf(withSize(size))).toBe(group)
  })

  it('puts every kind in a listed group, and an unknown kind in none', () => {
    const keys = new Set<string>(POWER_TOOL_GROUPS.map((group) => group.key))
    expect(TOOL_KINDS.every((kind) => keys.has(powerToolGroupOf(withSize(kind)) ?? ''))).toBe(true)
    expect(powerToolGroupOf(withSize('unknown'))).toBeNull()
  })
})
