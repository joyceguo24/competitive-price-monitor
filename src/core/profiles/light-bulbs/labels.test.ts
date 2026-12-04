import { describe, expect, it } from 'vitest'
import type { CategoryAttributes } from '@/core/profiles/types'
import { LIGHT_BULB_GROUPS, LIGHT_BULB_LABELS, groupOfLightBulb } from './labels'
import { COLOUR_VALUES, DETAIL_KEYS, SCOPE_REASONS, SIZE_VALUES } from './vocabulary'

const { value } = LIGHT_BULB_LABELS

describe('light bulb labels', () => {
  it('names the category, its unit and its three keys', () => {
    expect(LIGHT_BULB_LABELS).toMatchObject({ name: 'Light bulbs', unit: 'bulb', units: 'bulbs', slots: { size: 'Shape and base', chemistry: 'Brightness', rechargeable: 'Light colour' } })
  })

  it('words a shape and base', () => {
    expect(value('size', 'a19_e26')).toBe('A19, E26 base')
    expect(value('size', 'b_e12')).toBe('Blunt tip (B), E12 base')
    expect(value('size', 'par30l_e26')).toBe('PAR30 long neck, E26 base')
    expect(value('size', 'mr16_gu5_3')).toBe('MR16, GU5.3 base')
    expect(value('size', 'g16_5_e12')).toBe('G16.5, E12 base')
    expect(value('size', 'gu10')).toBe('GU10 base')
    expect(value('size', 'multiple')).toBe('Several shapes')
    expect(value('size', 'other')).toBe('Other shape or base')
  })

  it('words every size and colour of the vocabulary', () => {
    for (const size of SIZE_VALUES) expect(value('size', size)).not.toBe(size)
    for (const colour of COLOUR_VALUES) expect(value('rechargeable', colour)).not.toBe(colour)
  })

  it('words a brightness', () => {
    expect(value('chemistry', '60w')).toBe('60 W equivalent')
    expect(value('chemistry', '43w')).toBe('43 W')
    expect(value('chemistry', '30_70_100w')).toBe('30/70/100 W three-way')
  })

  it('words a light colour', () => {
    expect(value('rechargeable', '2700k')).toBe('2700 K soft white')
    expect(value('rechargeable', '5000k')).toBe('5000 K daylight')
    expect(value('rechargeable', 'colour_changing')).toBe('Colour changing')
    expect(value('rechargeable', 'black_light')).toBe('Black light')
  })

  it('reads unknown as Unknown, and shows a value it does not know as it is', () => {
    expect(value('size', 'unknown')).toBe('Unknown')
    expect(value('chemistry', 'unknown')).toBe('Unknown')
    expect(value('rechargeable', 'unknown')).toBe('Unknown')
    expect(value('size', 'zz_e99')).toBe('zz_e99')
    expect(value('chemistry', 'bright')).toBe('bright')
    expect(value('rechargeable', 'mauve')).toBe('mauve')
  })

  it('words every scope reason and detail, and shows one it does not know as it is', () => {
    for (const reason of SCOPE_REASONS) expect(LIGHT_BULB_LABELS.scopeReason(reason)).toMatch(/^[A-Z]/)
    for (const key of DETAIL_KEYS) expect(LIGHT_BULB_LABELS.detail(key)).toMatch(/^[A-Z]/)
    expect(LIGHT_BULB_LABELS.scopeReason('vehicle_bulb')).toBe('Vehicle bulb')
    expect(LIGHT_BULB_LABELS.detail('lumens')).toBe('Lumens')
    expect(LIGHT_BULB_LABELS.scopeReason('nonsense')).toBe('nonsense')
    expect(LIGHT_BULB_LABELS.detail('nonsense')).toBe('nonsense')
  })
})

describe('light bulb groups', () => {
  const withSize = (size: string): CategoryAttributes =>
    ({ size: { value: size, source: 'title', conflict: null } }) as unknown as CategoryAttributes

  it('lists the overview groups in display order', () => {
    expect(LIGHT_BULB_GROUPS.map((group) => group.key)).toEqual(['standard', 'reflector', 'decorative', 'other'])
    expect(LIGHT_BULB_GROUPS[0]).toEqual({ key: 'standard', label: 'Standard (A shapes)' })
  })

  it('puts a product in the group of its shape', () => {
    expect(groupOfLightBulb(withSize('a21_e26'))).toBe('standard')
    expect(groupOfLightBulb(withSize('par38_e26'))).toBe('reflector')
    expect(groupOfLightBulb(withSize('st19_e26'))).toBe('decorative')
    expect(groupOfLightBulb(withSize('other'))).toBe('other')
    expect(groupOfLightBulb(withSize('unknown'))).toBeNull()
  })
})
