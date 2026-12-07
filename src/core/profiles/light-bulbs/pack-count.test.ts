import { describe, expect, it } from 'vitest'
import { findPackCount, namesSeveralBulbs } from './pack-count'

describe('findPackCount', () => {
  it.each([
    ['60-Watt Equivalent A19 Non-Dimmable LED Light Bulb Soft White (4-Pack)', 4],
    ['GE 60W LED Soft White Light Bulb 4 Pk', 4],
    ['GE 60W LED Soft White Light Bulb - 2 Pk', 2],
    ['GE 10.5W LED Relax HD Soft White Light Bulbs 4 Ct', 4],
    ['GE LED 5W CAC Bent Tip SW 2ct', 2],
    ['GE 40W Soft White Bent Tip Light Bulb 4-Pak', 4],
    ['Ultra Performance 2pc R40 250W Heat Lamp Bulb', 2],
    ['GE Basic LED 60W Daylight A19 Lightbulbs 4 Pack', 4],
    ['A19 LED Light Bulbs, 12 Count', 12],
    ['A19 LED Light Bulb (Pack of 6)', 6],
    ['BR30 LED Flood Light Bulb, 6 per Case', 6],
    ['PAR38 LED Flood Light Bulb Twin Pack', 2],
    ['GE 150W A21 Crystal Clear Standard Light Bulb 1 Pk', 1],
  ])('reads %s', (title, value) => {
    expect(findPackCount(title)).toEqual({ kind: 'count', value })
  })

  it('reads no count from a voltage, a wattage, a three-way, lumens or a panel count', () => {
    expect(findPackCount('GE 3-Way 30-70-100W A21 120V 4-Panel 3000 Lumen LED Bulb')).toEqual({ kind: 'none' })
    expect(findPackCount('GE 150W A21 Crystal Clear Standard Light Bulb')).toEqual({ kind: 'none' })
  })

  it('reads a count said twice once', () => {
    expect(findPackCount('A19 LED Light Bulb (4-Pack) Pack of 4')).toEqual({ kind: 'count', value: 4 })
  })

  it('reports counts that disagree, smallest first', () => {
    expect(findPackCount('A19 LED Light Bulb (4-Pack) 2 Pk')).toEqual({ kind: 'ambiguous', values: [2, 4] })
  })
})

describe('namesSeveralBulbs', () => {
  it.each(['GE 43W A19 Halogen Crystal Clear Light Bulbs', 'GE Basic LED 60W Daylight A19 Lightbulbs', 'Indoor Floodlights', 'Decorative Bulbs'])('hears a plural in %s', (title) => {
    expect(namesSeveralBulbs(title)).toBe(true)
  })

  it.each(['GE 150W A21 Crystal Clear Standard Light Bulb', 'GE 65W BR30 Soft White Indoor Floodlight'])('hears one bulb in %s', (title) => {
    expect(namesSeveralBulbs(title)).toBe(false)
  })
})
