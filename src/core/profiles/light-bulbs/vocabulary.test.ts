import { describe, expect, it } from 'vitest'
import {
  COLOUR_VALUES,
  DETAIL_KEYS,
  EQUIVALENT_WATTS,
  SCOPE_REASONS,
  SIZE_VALUES,
  composeSize,
  groupOfSize,
  isBrightnessValue,
  isColourValue,
  isKnownSize,
  threeWayValue,
  wattsValue,
} from './vocabulary'

const SNAKE_CASE = /^[a-z0-9]+(?:_[a-z0-9]+)*$/

describe('the light bulb vocabulary', () => {
  it('names every value of every key in snake_case, once', () => {
    for (const values of [SIZE_VALUES, COLOUR_VALUES, SCOPE_REASONS, DETAIL_KEYS]) {
      expect(new Set(values).size).toBe(values.length)
      for (const value of values) expect(value).toMatch(SNAKE_CASE)
    }
  })

  it('knows a size from the vocabulary, and not unknown, other or multiple', () => {
    expect(isKnownSize('a19_e26')).toBe(true)
    expect(isKnownSize('gu10')).toBe(true)
    for (const value of ['unknown', 'other', 'multiple', 'a19', 'A19_E26']) expect(isKnownSize(value)).toBe(false)
  })

  it('composes a shape and a base into a size, or nothing when the pair is not compared', () => {
    expect(composeSize('a19', 'e26')).toBe('a19_e26')
    expect(composeSize('b', 'e12')).toBe('b_e12')
    expect(composeSize('mr16', 'bi_pin')).toBe('mr16_gu5_3')
    expect(composeSize('mr16', 'gu10')).toBe('gu10')
    expect(composeSize(null, 'gu10')).toBe('gu10')
    expect(composeSize('a19', 'e12')).toBeNull()
    expect(composeSize('a19', 'outside')).toBeNull()
    expect(composeSize(null, 'e26')).toBeNull()
  })

  it('writes a brightness as whole watts, or three of them for a three-way bulb', () => {
    expect(wattsValue(60)).toBe('60w')
    expect(threeWayValue([30, 70, 100])).toBe('30_70_100w')
    for (const value of ['60w', '7w', '250w', '30_70_100w']) expect(isBrightnessValue(value)).toBe(true)
    for (const value of ['unknown', '60', '8.5w', '0w', '060w', '1000w', '30_70w', 'w']) expect(isBrightnessValue(value)).toBe(false)
    expect(EQUIVALENT_WATTS).toContain(60)
  })

  it('knows the light colours', () => {
    for (const value of ['2700k', '5000k', 'tunable', 'colour_changing', 'red', 'black_light']) expect(isColourValue(value)).toBe(true)
    for (const value of ['unknown', '2750k', 'white']) expect(isColourValue(value)).toBe(false)
  })

  it('puts each size in a group of the overview', () => {
    expect(groupOfSize('a19_e26')).toBe('standard')
    expect(groupOfSize('br30_e26')).toBe('reflector')
    expect(groupOfSize('gu10')).toBe('reflector')
    expect(groupOfSize('ca_e12')).toBe('decorative')
    expect(groupOfSize('other')).toBe('other')
    expect(groupOfSize('multiple')).toBe('other')
    expect(groupOfSize('unknown')).toBeNull()
  })
})
