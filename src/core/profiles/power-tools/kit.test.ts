import { describe, expect, it } from 'vitest'
import { batteriesFromWords, kitFromWords, portsFromWords } from './kit'
import { wordsOf } from './words'

describe('kitFromWords', () => {
  it.each([
    ['M18 FUEL 1/2 in. Hammer Drill/Driver (Tool-Only)', 'tool_only'],
    ['20V MAX XR Cordless Brushless 1/2 in. Drill/Driver (Tool Only)', 'tool_only'],
    ['Milwaukee M18 FUEL 1/2 in. Hammer Drill/Driver Bare Tool', 'tool_only'],
    ['DEWALT 20V MAX XR 3/8 in. Compact Impact Wrench Bare', 'tool_only'],
    ['DEWALT 20V MAX Cordless Tripod Light, Light Only', 'tool_only'],
    ['Milwaukee M18 Cordless Jobsite Fan (Fan Only)', 'tool_only'],
    ['20V MAX Drill/Driver, Batteries and Charger Not Included', 'tool_only'],
    ['M18 FUEL 9 Gal. Dual Battery Wet/Dry Vacuum (Tool-Only)', 'tool_only'],
    ['Milwaukee M18 FUEL 1/2 in. Hammer Drill/Driver Kit', 'kit'],
    ['M18 FUEL 1/2 in. Hammer Drill/Driver Kit with (2) 5.0 Ah Batteries, Charger and Bag', 'kit'],
    ['DEWALT 20V MAX 1/2 in. Cordless Compact Impact Wrench w/ POWERSTACK Battery', 'kit'],
    ['M18 18V Cordless 2-Speed Grease Gun with One 3.0 Ah Battery', 'kit'],
    ['DEWALT 20V MAX 5 Ah ATOMIC Impact Driver', 'kit'],
    ['20V MAX Brushless Drill/Driver, Batteries Included', 'kit'],
    ['M18 FUEL 1/2 in. Hammer Drill/Driver', null],
    ['M18 FUEL 9 Gal. Dual Battery Wet/Dry Vacuum', null],
  ] as const)('%j -> %s', (title, expected) => {
    expect(kitFromWords(wordsOf(title))).toBe(expected)
  })
})

describe('batteriesFromWords', () => {
  it.each([
    ['M18 FUEL Hammer Drill/Driver Kit with (2) 5.0 Ah Batteries, Charger and Bag', 2],
    ['M18 Grease Gun with One 3.0 Ah Battery', 1],
    ['20V MAX Drill/Driver Kit w/ 2 Batteries', 2],
    ['20V MAX XR Drill/Driver Kit w/ Battery', 1],
    ['M18 FUEL Hammer Drill/Driver (Tool-Only)', 0],
    ['M18 FUEL Hammer Drill/Driver Kit w/ Batteries', null],
    ['M18 FUEL 9 Gal. Dual Battery Wet/Dry Vacuum Kit', null],
  ] as const)('%j -> %s', (title, expected) => {
    expect(batteriesFromWords(wordsOf(title))).toBe(expected)
  })
})

describe('portsFromWords', () => {
  it.each([
    ['Milwaukee M18 Six Pack Sequential Charger', 'multi_port'],
    ['Milwaukee M18 PACKOUT 6-Bay Rapid Charger', 'multi_port'],
    ['Milwaukee M18 Dual Bay Simultaneous Super Charger', 'multi_port'],
    ['DEWALT 4-Port Li-Ion Fast Charger', 'multi_port'],
    ['DEWALT Combination Dual Port Fast Charger', 'multi_port'],
    ['DEWALT 12V/20V MAX Jobsite Charging Station', 'multi_port'],
    ['M18 and M12 Multi-Voltage Battery Charger', 'single_port'],
    ['DEWALT 12A Fast Charger', 'single_port'],
  ] as const)('%j -> %s', (title, expected) => {
    expect(portsFromWords(wordsOf(title))).toBe(expected)
  })
})
