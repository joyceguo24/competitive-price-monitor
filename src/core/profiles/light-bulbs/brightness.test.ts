import { describe, expect, it } from 'vitest'
import { brightnessOfLumens, findLumens, findTechnology, readWattage } from './brightness'

describe('findTechnology', () => {
  it.each([
    ['60-Watt Equivalent A19 Dimmable LED Light Bulb', 'led'],
    ['GE Reveal 75W Equivalent LED 13W Light Bulb', 'led'],
    ['Satco 43W A19 Halogen 2900K Clear Light Bulb 2 Ct', 'halogen'],
    ['GE 100W A19 Incandescent Saf-T-Gard Rough Service Light Bulb 1 Pk', 'incandescent'],
    ['GE Inc 25W B10 Blunt Tip Clear 2ct', 'incandescent'],
    ['Westinghouse 13 Watt Mini Twist CFL Bulbs 4 Pk', 'cfl'],
    ['23-Watt Compact Fluorescent Spiral Light Bulb', 'cfl'],
    ['GE 32W T8 Cool White Fluorescent Light Bulb', 'fluorescent'],
    ['GE 175W Multi-Vapor HID Metal Halide Light Bulb', 'hid'],
  ])('reads %s', (title, technology) => {
    expect(findTechnology(title)).toBe(technology)
  })

  it('says nothing when the title names no technology', () => {
    expect(findTechnology('GE 150W A21 Crystal Clear Standard Light Bulb')).toBeNull()
  })
})

describe('readWattage', () => {
  it.each([
    ['60-Watt Equivalent A19 Non-Dimmable LED Light Bulb Soft White (4-Pack)', '60w'],
    ['GE 65W Equivalent BR30 Relax LED HD Soft White Dimmable Indoor Bulb 2 Pk', '65w'],
    ['GE 85W Equivalent BR40 LED Daylight', '85w'],
    ['Satco 75 Watt Equivalent A19 LED Warm White Light Bulb 4 Pk', '75w'],
    ['LED A19 100W Replacement Soft White', '100w'],
    ['LED Bulb Replaces 40W Incandescent', '40w'],
    ['9-Watt (60-Watt Equiv.) A19 LED Light Bulb', '60w'],
    ['GE Reveal 40W Equivalent LED BC Blunt Tip Candelabra Bulbs 2 Pk', '40w'],
  ])('reads the equivalent of %s', (title, brightness) => {
    expect(readWattage(title, 'led', true).brightness).toBe(brightness)
  })

  it('reads a three-way equivalent, written either way', () => {
    expect(readWattage('30/70/100-Watt Equivalent A21 3-Way LED Light Bulb Soft White', 'led', true).brightness).toBe('30_70_100w')
    expect(readWattage('GE 3-Way 30-70-100W A19 LED Relax Soft White Frosted Light Bulb 1 Pk', 'led', true).brightness).toBe('30_70_100w')
    expect(readWattage('GE 50-100-150W A21 LED 2700K 3-Way Light Bulb 1 Pk', 'led', true).brightness).toBe('50_100_150w')
  })

  it('reads the actual wattage of an incandescent or halogen bulb as its brightness', () => {
    expect(readWattage('GE 100W A19 Incandescent Saf-T-Gard Rough Service Light Bulb 1 Pk', 'incandescent', true)).toEqual({ brightness: '100w', actualWatts: 100 })
    expect(readWattage('Satco 43W A19 Halogen 2900K Clear Light Bulb 2 Ct', 'halogen', true)).toEqual({ brightness: '43w', actualWatts: 43 })
    expect(readWattage('Westinghouse 50 Watt Eco-Halogen Flood Light Bulb', 'halogen', false).brightness).toBe('50w')
    expect(readWattage('GE 3-Way 50-200-250W A21 Soft White Incandescent Light Bulbs 2 Pk', 'incandescent', true).brightness).toBe('50_200_250w')
    expect(readWattage('Satco 30W-70W-100W A21 Incandescent 2700K 3-Way White Light Bulb 1 Ct', 'incandescent', true).brightness).toBe('30_70_100w')
  })

  it('reads a bare wattage when the title names no technology: incandescent or LED, it is the brightness class', () => {
    expect(readWattage('GE 150W A21 Crystal Clear Standard Light Bulb', null, true).brightness).toBe('150w')
    expect(readWattage('GE 15W Crystal Clear Bent Tip Bulb', null, false).brightness).toBe('15w')
  })

  it('reads a bare LED wattage as the equivalent only when it is one and the title says what bulb it is', () => {
    expect(readWattage('GE 60W LED Soft White Light Bulb 4 Pk', 'led', true)).toEqual({ brightness: '60w', actualWatts: null })
    expect(readWattage('GE 10.5W LED Relax HD Soft White Light Bulbs 4 Ct', 'led', true)).toEqual({ brightness: null, actualWatts: 10.5 })
    expect(readWattage('GE 22W LED A21 Ultra Bright Daylight Light Bulb 1 Pk', 'led', true)).toEqual({ brightness: null, actualWatts: 22 })
    expect(readWattage('GE 30W LED A21 Daylight', 'led', true).brightness).toBeNull()
    expect(readWattage('GT-Lite 100W 120V E26 LED Bulb', 'led', false).brightness).toBeNull()
    expect(readWattage('GE 3-Way 5-9-16W A21 LED Refresh HD Daylight Frosted Light Bulb 1 Pk', 'led', true).brightness).toBeNull()
  })

  it('keeps the actual wattage of an LED bulb beside its equivalent', () => {
    expect(readWattage('GE Reveal 75W Equivalent LED 13W Light Bulb', 'led', true)).toEqual({ brightness: '75w', actualWatts: 13 })
    expect(readWattage('Satco 45W Equivalent LED 8.5W Quick Trim Light Bulb 2 Pk', 'led', true)).toEqual({ brightness: '45w', actualWatts: 8.5 })
  })

  it("reads no brightness from a compact fluorescent bulb's own wattage", () => {
    expect(readWattage('Westinghouse 13 Watt Mini Twist CFL Bulbs 4 Pk', 'cfl', false)).toEqual({ brightness: null, actualWatts: 13 })
    expect(readWattage('60W Equivalent CFL Spiral', 'cfl', false).brightness).toBe('60w')
  })

  it('reads nothing when equivalents disagree or several bare wattages are given', () => {
    expect(readWattage('60W Equivalent and 75W Equivalent A19 LED', 'led', true).brightness).toBeNull()
    expect(readWattage('GE 100W 150W A21 Bulb', null, true)).toEqual({ brightness: null, actualWatts: null })
  })

  it('does not read a count, a voltage or "w/" as watts', () => {
    expect(readWattage('LED Bulb 2 w/ Remote 120V 3-Way (4-Pack)', null, true)).toEqual({ brightness: null, actualWatts: null })
    expect(readWattage('Satco 9W A19 LED 3000K Light Bulbs 10 Pk', 'led', true)).toEqual({ brightness: null, actualWatts: 9 })
  })
})

describe('lumens', () => {
  it.each([
    ['GT-Lite Dimmable BR30 Light Bulb 650 Lumen 2700K 6 Pk', 650],
    ['A19 LED 1,600 Lumens', 1600],
    ['GT-Lite 10,000 Lumen Adjustable 3-Panel LED Garage Bulb', 10000],
    ['800 lm Soft White', 800],
  ])('finds the lumens of %s', (text, lumens) => {
    expect(findLumens(text)).toBe(lumens)
  })

  it('finds none when no lumens are given', () => {
    expect(findLumens('60-Watt Equivalent A19 LED')).toBeNull()
  })

  it.each([
    [310, '40w'],
    [450, '40w'],
    [749, '40w'],
    [750, '60w'],
    [800, '60w'],
    [1049, '60w'],
    [1050, '75w'],
    [1100, '75w'],
    [1489, '75w'],
    [1490, '100w'],
    [1600, '100w'],
    [2600, '100w'],
    [2601, '150w'],
    [3300, '150w'],
  ])('takes %i lumens as the brightness of a %s bulb', (lumens, brightness) => {
    expect(brightnessOfLumens(lumens)).toBe(brightness)
  })

  it('takes no brightness from lumens outside the stated ranges', () => {
    expect(brightnessOfLumens(250)).toBeNull()
    expect(brightnessOfLumens(3301)).toBeNull()
  })
})
