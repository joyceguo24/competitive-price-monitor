import { describe, expect, it } from 'vitest'
import { brushlessFromWords, detailsOf, sizeInTitle, type DetailFacts } from './details'

const facts = (overrides: Partial<DetailFacts>): DetailFacts => ({
  kind: 'drill_driver',
  title: 'M18 FUEL 1/2 in. Hammer Drill/Driver',
  ampHours: [],
  brushless: null,
  specSize: null,
  batteries: null,
  toolCount: null,
  ...overrides,
})

describe('detailsOf', () => {
  it('shows a drill kit\'s chuck, motor, batteries and their capacity', () => {
    const details = detailsOf(
      facts({ title: 'M18 FUEL Brushless 1/2 in. Hammer Drill/Driver Kit w/ (2) 5.0 Ah Batteries', ampHours: [5], brushless: true, batteries: 2, kind: 'hammer_drill' }),
    )
    expect(details).toEqual({ amp_hours: '5.0 Ah', brushless: 'yes', chuck_or_drive_size: '1/2 in.', batteries_included: '2' })
  })

  it('shows a saw\'s blade size, a combo kit\'s tool count and a bare tool\'s empty box', () => {
    expect(detailsOf(facts({ kind: 'circular_saw', title: 'M18 FUEL 7-1/4 in. Circular Saw (Tool-Only)', batteries: 0, brushless: false }))).toEqual({
      blade_size: '7-1/4 in.',
      brushless: 'no',
      batteries_included: '0',
    })
    expect(detailsOf(facts({ kind: 'combo_kit', title: 'M18 FUEL 7-Tool Combo Kit', toolCount: 7, batteries: 2 }))).toEqual({ tool_count: '7', batteries_included: '2' })
  })

  it('prefers the table\'s size, lists several capacities, and leaves out what no source gave', () => {
    expect(detailsOf(facts({ specSize: '1/2 in.', title: 'M18 Drill/Driver' }))).toEqual({ chuck_or_drive_size: '1/2 in.' })
    expect(detailsOf(facts({ kind: 'battery_starter_kit', title: 'Starter Kit with 4.0 Ah and 5.0 Ah Batteries', ampHours: [4, 5] }))).toEqual({ amp_hours: '4.0 Ah, 5.0 Ah' })
    expect(detailsOf(facts({ kind: 'unknown', title: 'Mystery Product' }))).toEqual({})
  })
})

describe('brushlessFromWords', () => {
  it('reads the motor a title names, and nothing from one that names none', () => {
    expect(brushlessFromWords('m18 fuel brushless hammer drill')).toBe(true)
    expect(brushlessFromWords('20v max brushed drill driver')).toBe(false)
    expect(brushlessFromWords('m18 hammer drill')).toBeNull()
  })
})

describe('sizeInTitle', () => {
  it.each([
    ['M18 FUEL 1/2 in. Hammer Drill/Driver', '1/2 in.'],
    ['M18 FUEL 1-1/8 in. SDS Plus Rotary Hammer', '1-1/8 in.'],
    ['20V MAX XR 4-1/2 in./5 in. Grinder', '4-1/2 in.'],
    ['FLEXVOLT 12 in. Miter Saw', '12 in.'],
    ['Drill/Driver 1/2" Chuck', '1/2 in.'],
    ['M18 FUEL Hammer Drill/Driver', null],
    ['3-in-1 Backpack Vacuum', null],
  ] as const)('%j -> %s', (title, expected) => {
    expect(sizeInTitle(title)).toBe(expected)
  })
})
