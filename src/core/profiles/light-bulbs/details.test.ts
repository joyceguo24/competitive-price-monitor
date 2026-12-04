import { describe, expect, it } from 'vitest'
import { buildDetails, type DetailFacts } from './details'

const facts = (overrides: Partial<DetailFacts>): DetailFacts => ({
  title: '',
  lumens: null,
  actualWatts: null,
  dimmable: null,
  technology: null,
  lifeHours: null,
  kelvin: null,
  shapeCode: null,
  ...overrides,
})

describe('buildDetails', () => {
  it('writes the facts as a person reads them, and leaves out what is not given', () => {
    expect(buildDetails(facts({ lumens: 1600, actualWatts: 8.5, dimmable: 'yes', technology: 'cfl', lifeHours: 25000, kelvin: 2900, shapeCode: 'A19' }))).toEqual({
      lumens: '1600',
      watts: '8.5',
      dimmable: 'Yes',
      technology: 'CFL',
      life_hours: '25000',
      colour_temperature: '2900 K',
      shape: 'A19',
    })
    expect(buildDetails(facts({ title: 'A19 LED Light Bulb' }))).toEqual({})
  })

  it('asks the title for what the specification table does not say, and the table first', () => {
    expect(buildDetails(facts({ title: 'A19 Non-Dimmable LED 25,000 Hour' }))).toMatchObject({ dimmable: 'No', life_hours: '25000' })
    expect(buildDetails(facts({ title: 'A19 Dimmable LED 25,000 Hour', dimmable: 'no', lifeHours: 15000 }))).toMatchObject({ dimmable: 'No', life_hours: '15000' })
  })

  it('names a smart bulb and the features that set a bulb apart', () => {
    expect(buildDetails(facts({ title: 'GE Motion Sensing PAR38 Dusk to Dawn Wi-Fi Floodlight' }))).toEqual({ smart: 'Yes', feature: 'Dusk to dawn, Motion sensing' })
    expect(buildDetails(facts({ title: 'GE 60W A21 Soft White LED Battery Backup Smart Light Bulb' })).feature).toBe('Battery backup')
  })

  it('names the glass finish, which tells two bulbs of one line apart', () => {
    expect(buildDetails(facts({ title: 'GE 4.5W Relax LED G25 Soft White Clear Globe Light Bulbs 2 Pk' })).finish).toBe('Clear')
    expect(buildDetails(facts({ title: 'GE 150W A21 Crystal Clear Standard Light Bulb' })).finish).toBe('Clear')
    expect(buildDetails(facts({ title: 'GE LED 5W Blunt Tip Clr 2ct' })).finish).toBe('Clear')
    expect(buildDetails(facts({ title: 'GE 12W LED A19 Soft White Frosted Light Bulbs 4 Pk' })).finish).toBe('Frosted')
    expect(buildDetails(facts({ title: 'GE 3W LED ST19 Vintage Style Amber Glass Light Bulb 1 Pk' })).finish).toBe('Amber')
    expect(buildDetails(facts({ title: 'A19 LED Clear and Frosted Variety Pack' })).finish).toBeUndefined()
  })
})
