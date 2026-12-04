import { describe, expect, it } from 'vitest'
import { compareDescription, groupNoun, groupWords } from './group-words'

describe('the words for the Compare page’s groups', () => {
  it('keeps the batteries’ words exactly as they were', () => {
    expect(groupWords('batteries', 'Batteries')).toEqual({ noun: 'size', heading: 'Size', all: 'All sizes', landmark: 'Battery sizes' })
    expect(groupNoun('batteries')).toBe('size')
    expect(compareDescription(groupNoun('batteries'))).toBe("Our price against the competitor's equivalent price for every matched product: by size, as a spread, and item by item.")
  })

  it('calls another profile’s groups by the name the profile gives them', () => {
    expect(groupWords('trash_bags', 'Trash bags')).toEqual({ noun: 'bag type', heading: 'Bag type', all: 'All bag types', landmark: 'Bag types' })
    expect(groupWords('power_tools', 'Power tools')).toMatchObject({ heading: 'Kind of tool', landmark: 'Kinds of tool' })
    expect(groupNoun('light_bulbs')).toBe('shape')
    expect(compareDescription(groupNoun('light_bulbs'))).toBe("Our price against the competitor's equivalent price for every matched product: by shape, as a spread, and item by item.")
  })
})
