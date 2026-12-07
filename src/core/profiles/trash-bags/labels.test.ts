import { describe, expect, it } from 'vitest'
import type { CategoryAttributes } from '../types'
import { groupOfBag, TRASH_BAG_GROUPS, trashBagLabels } from './labels'
import { normalizeTrashBag } from './normalize'
import { BAG_TYPES, CLOSURES, DETAIL_KEYS, SCOPE_REASONS } from './vocabulary'

const BASE = normalizeTrashBag({ title: '13 Gal. Tall Kitchen Drawstring Trash Bags (80-Count)', brandRaw: 'Glad', modelRaw: null, specifications: null, packQuantity: null }).attributes
const withType = (value: string): CategoryAttributes => ({ ...BASE, chemistry: { value, source: 'title', conflict: null } })

describe('the trash bag labels', () => {
  it('names the category, its unit and its three keys', () => {
    expect(trashBagLabels).toMatchObject({ name: 'Trash bags', unit: 'bag', units: 'bags', slots: { size: 'Capacity', chemistry: 'Bag type', rechargeable: 'Closure' } })
  })

  it('says a capacity in words', () => {
    expect(trashBagLabels.value('size', '13_gal')).toBe('13 gal')
    expect(trashBagLabels.value('size', '2_6_gal')).toBe('2.6 gal')
    expect(trashBagLabels.value('size', '30_to_33_gal')).toBe('30–33 gal')
    expect(trashBagLabels.value('size', 'multiple')).toBe('Several capacities')
    expect(trashBagLabels.value('size', 'other')).toBe('Other capacity')
    expect(trashBagLabels.value('size', 'unknown')).toBe('Unknown')
  })

  it('has words for every type and closure, and reads "unknown" as Unknown', () => {
    BAG_TYPES.forEach((type) => expect(trashBagLabels.value('chemistry', type)).toMatch(/^[A-Z][a-z]+(?: [a-z]+)*$/))
    CLOSURES.forEach((closure) => expect(trashBagLabels.value('rechargeable', closure)).toMatch(/^[A-Z][a-z]+(?: [a-z]+)*$/))
    expect(trashBagLabels.value('chemistry', 'large')).toBe('Large and outdoor')
    expect(trashBagLabels.value('chemistry', 'lawn_and_leaf')).toBe('Lawn and leaf')
    expect(trashBagLabels.value('rechargeable', 'flap_tie')).toBe('Flap tie')
    expect(trashBagLabels.value('rechargeable', 'none')).toBe('No closure')
    expect(trashBagLabels.value('chemistry', 'unknown')).toBe('Unknown')
    expect(trashBagLabels.value('rechargeable', 'unknown')).toBe('Unknown')
  })

  it('says a value it does not know in plain words rather than as a key', () => {
    expect(trashBagLabels.value('chemistry', 'drum_liner')).toBe('Drum liner')
    expect(trashBagLabels.value('size', 'twelve')).toBe('Twelve')
    expect(trashBagLabels.value('rechargeable', 'constructor')).toBe('Constructor')
    expect(trashBagLabels.detail('toString')).toBe('ToString')
  })

  it('has distinct words for every scope reason', () => {
    const words = SCOPE_REASONS.map(trashBagLabels.scopeReason)
    expect(new Set(words).size).toBe(SCOPE_REASONS.length)
    expect(trashBagLabels.scopeReason('multi_size')).toBe('Several capacities in one pack')
    expect(trashBagLabels.scopeReason('some_new_reason')).toBe('Some new reason')
  })

  it('names every detail', () => {
    expect(DETAIL_KEYS.map(trashBagLabels.detail)).toEqual(['Scent', 'Thickness (mil)', 'Colour', 'Material'])
    expect(trashBagLabels.detail('fits_can')).toBe('Fits can')
  })
})

describe('the overview groups', () => {
  it('lists the groups in display order', () => {
    expect(TRASH_BAG_GROUPS).toEqual([
      { key: 'kitchen', label: 'Kitchen' },
      { key: 'small', label: 'Small' },
      { key: 'large', label: 'Large and outdoor' },
      { key: 'contractor', label: 'Contractor' },
      { key: 'lawn_and_leaf', label: 'Lawn and leaf' },
      { key: 'other', label: 'Other' },
    ])
  })

  it.each([
    ['kitchen', 'kitchen'],
    ['small', 'small'],
    ['large', 'large'],
    ['contractor', 'contractor'],
    ['lawn_and_leaf', 'lawn_and_leaf'],
    ['paper_lawn', 'lawn_and_leaf'],
    ['compactor', 'other'],
    ['recycling', 'other'],
  ])('puts a %s bag in the %s group', (type, group) => {
    expect(groupOfBag(withType(type))).toBe(group)
  })

  it('puts a bag of no known type in no group', () => {
    expect(groupOfBag(withType('unknown'))).toBeNull()
    expect(groupOfBag(withType('drum_liner'))).toBeNull()
  })

  it('names a group for every type', () => {
    const keys = TRASH_BAG_GROUPS.map((group) => group.key)
    BAG_TYPES.forEach((type) => expect(keys).toContain(groupOfBag(withType(type))))
  })
})
