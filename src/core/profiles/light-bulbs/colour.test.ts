import { describe, expect, it } from 'vitest'
import { colourOfKelvin, colourOfSpecValue, findColour, findKelvin } from './colour'

describe('colourOfKelvin', () => {
  it.each([
    [1800, '2200k'],
    [2000, '2200k'],
    [2200, '2200k'],
    [2400, '2200k'],
    [2500, '2700k'],
    [2700, '2700k'],
    [2850, '2700k'],
    [2900, '3000k'],
    [3000, '3000k'],
    [3050, '3000k'],
    [3500, '3500k'],
    [4000, '4000k'],
    [4100, '4000k'],
    [5000, '5000k'],
    [5500, '5000k'],
    [6000, '6500k'],
    [6500, '6500k'],
  ])('puts %i K in the %s class', (kelvin, colour) => {
    expect(colourOfKelvin(kelvin)).toBe(colour)
  })

  it('puts nothing outside the range of white light in a class', () => {
    expect(colourOfKelvin(1000)).toBeNull()
    expect(colourOfKelvin(9000)).toBeNull()
  })
})

describe('findColour', () => {
  it('reads a stated Kelvin value, which wins over a colour word', () => {
    expect(findColour('Satco 15.5W A19 LED 2700K Warm White Light Bulbs 4 Pk', 'led')).toBe('2700k')
    expect(findColour('A19 LED Light Bulb Soft White 3000K', 'led')).toBe('3000k')
    expect(findColour('65-Watt Equivalent BR30 Dimmable LED Light Bulb Daylight (5000 K)', 'led')).toBe('5000k')
    expect(findColour('Satco 43W A19 Halogen 2900K Soft White Light Bulb 2 Ct', 'halogen')).toBe('3000k')
    expect(findColour('LED Bulb 5000-Kelvin', 'led')).toBe('5000k')
  })

  it('reads the colour words whose meaning does not vary between brands', () => {
    expect(findColour('GE 60W LED Soft White Light Bulb 4 Pk', 'led')).toBe('2700k')
    expect(findColour('GE 150W A21 Soft White Incandescent Light Bulb', 'incandescent')).toBe('2700k')
    expect(findColour('GE LED 5W CAC Bent Tip SW 2ct', 'led')).toBe('2700k')
    expect(findColour('GE 13W Day Light LED Bulb 3 Pk', 'led')).toBe('5000k')
    expect(findColour('GE 40W LED Daylight Light Bulb 4 Pk', 'led')).toBe('5000k')
    expect(findColour('A19 LED Cool White', 'led')).toBe('4000k')
    expect(findColour('GE 4W LED ST19 Vintage Style Warm Candle Light Amber Glass Light Bulb 1 Pk', 'led')).toBe('2200k')
  })

  it('leaves the words whose meaning varies by brand unread', () => {
    expect(findColour('90-Watt Equivalent PAR38 LED Bright White', 'led')).toBeNull()
    expect(findColour('Satco 75 Watt Equivalent A19 LED Warm White Light Bulb 4 Pk', 'led')).toBeNull()
    expect(findColour('Satco 75 Watt Equivalent A19 LED Natural Light Light Bulb 4 Pk', 'led')).toBeNull()
    expect(findColour('A19 LED Soft White and Daylight', 'led')).toBeNull()
  })

  it("does not read a halogen's soft white finish or a fluorescent's daylight as a colour temperature", () => {
    expect(findColour('GE 43W G25 SW Bulb', 'halogen')).toBeNull()
    expect(findColour('Satco 53W A19 Halogen Soft White', 'halogen')).toBeNull()
    expect(findColour('13W Mini Twist CFL Daylight', 'cfl')).toBeNull()
  })

  it('reads light that changes or can be chosen', () => {
    expect(findColour('GE A19 C by GE Full Color Smart Bulb 2 Pk', 'led')).toBe('colour_changing')
    expect(findColour('GE 8.5W BR30 LED Color Changing Indoor Floodlight Bulb 1 Pk', 'led')).toBe('colour_changing')
    expect(findColour('Smart A19 RGBW LED Bulb 2700K', 'led')).toBe('colour_changing')
    expect(findColour('GE C-Sleep Tunable White LED A19 Gen 2 Bulbs 2 Pk', 'led')).toBe('tunable')
    expect(findColour('Smart A19 LED Tunable White 2700K-6500K', 'led')).toBe('tunable')
    expect(findColour('A19 LED 5CCT Selectable', 'led')).toBe('selectable')
    expect(findColour('A19 LED 2700K/3000K/5000K Selectable', 'led')).toBe('selectable')
  })

  it('reads a fixed colour', () => {
    expect(findColour('GE 3W LED A15 Red Clear Party Light Bulb 1 Pk', 'led')).toBe('red')
    expect(findColour('GE 9W LED A19 Outdoor Yellow Bug Light Bulb 1 Pk', 'led')).toBe('yellow')
    expect(findColour('Satco 60W A19 Incandescent Chase-A-Bug Yellow Light Bulb 2 Ct', 'incandescent')).toBe('yellow')
    expect(findColour('GE 5W LED A19 Black Light Outdoor Light Bulb 1 Pk', 'led')).toBe('black_light')
    expect(findColour('Party Bulbs Red Green Blue', 'led')).toBeNull()
  })

  it('reads nothing from several Kelvin values that no word explains', () => {
    expect(findColour('A19 LED 2700K and 5000K', 'led')).toBeNull()
  })

  it('reads nothing when nothing is said', () => {
    expect(findColour('GE 100W A19 Incandescent Saf-T-Gard Rough Service Light Bulb 1 Pk', 'incandescent')).toBeNull()
    expect(findColour('LED Bulb 10000K', 'led')).toBeNull()
  })
})

describe('colourOfSpecValue', () => {
  it.each([
    ['2700', '2700k'],
    ['2700.0', '2700k'],
    ['5000 K', '5000k'],
    ['Soft White', '2700k'],
    ['Tunable White', 'tunable'],
  ])('reads %s', (value, colour) => {
    expect(colourOfSpecValue(value, 'led')).toBe(colour)
  })

  it('reads nothing from an empty value or an unexplained range', () => {
    expect(colourOfSpecValue(' ', 'led')).toBeNull()
    expect(colourOfSpecValue('2700-6500', 'led')).toBeNull()
  })
})

describe('findKelvin', () => {
  it('finds one stated Kelvin value, in a title or a specification value', () => {
    expect(findKelvin('Satco 43W A19 Halogen 2900K Clear Light Bulb 2 Ct')).toBe(2900)
    expect(findKelvin('2700')).toBe(2700)
  })

  it('finds none when there is none or there are several', () => {
    expect(findKelvin('GE 60W LED Soft White')).toBeNull()
    expect(findKelvin('Tunable White 2700K-6500K')).toBeNull()
  })
})
