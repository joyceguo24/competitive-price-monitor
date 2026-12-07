import { describe, expect, it } from 'vitest'
import { findShape } from './shape'

const valueOf = (text: string) => findShape(text).value

describe('findShape', () => {
  it('reads a shape and the base the text states', () => {
    expect(findShape('40-Watt Equivalent B11 Candelabra Base E12 Dimmable LED Light Bulb Soft White (3-Pack)')).toEqual({ value: 'b_e12', baseInferred: false, code: 'B11' })
    expect(findShape('50-Watt Equivalent MR16 GU5.3 Dimmable LED Light Bulb Bright White')).toEqual({ value: 'mr16_gu5_3', baseInferred: false, code: 'MR16' })
    expect(valueOf('GE 3.5W LED CAM Vintage Style Warm Candle Light Amber Glass Bent Tip Medium Base Light Bulb 1 Pk')).toBe('ca_e26')
    expect(valueOf('GE 40W A15 Appliance Intermediate Base Light Bulb')).toBe('a15_e17')
    expect(valueOf('25-Watt Equivalent A15 Candelabra E12 LED Light Bulb')).toBe('a15_e12')
    expect(valueOf('GE Reveal 40W G16.5 Cand Base Clear')).toBe('g16_5_e12')
    expect(valueOf('LED Light Bulb A19 E26 Medium Screw Base')).toBe('a19_e26')
  })

  it('takes the usual medium base of a shape that names none, and says it did', () => {
    expect(findShape('60-Watt Equivalent A19 Non-Dimmable LED Light Bulb Soft White (4-Pack)')).toEqual({ value: 'a19_e26', baseInferred: true, code: 'A19' })
    expect(findShape('GE 10W A21 LED 2700K Light Bulbs 3 Pk')).toEqual({ value: 'a21_e26', baseInferred: true, code: 'A21' })
    expect(valueOf('65-Watt Equivalent BR30 Dimmable LED Light Bulb Daylight 5000K (6-Pack)')).toBe('br30_e26')
    expect(valueOf('GE 85W Equivalent BR40 LED Soft White Dimmable Indoor Floodlight')).toBe('br40_e26')
    expect(valueOf('GE 90W Equivalent PAR38 LED Bright White Dimmable Outdoor Floodlight')).toBe('par38_e26')
    expect(valueOf('GE 4.5W Relax LED G25 Soft White Frosted Globe Light Bulbs 2 Pk')).toBe('g25_e26')
    expect(valueOf('GE 4W LED ST19 Vintage Style Warm Candle Light Amber Glass Light Bulb 1 Pk')).toBe('st19_e26')
    expect(valueOf('GE 40W A15 Appliance Bulb 2 Pk')).toBe('a15_e26')
    expect(valueOf('GT-Lite 100W LED A-19 Daylight Light Bulb 10 Pk')).toBe('a19_e26')
  })

  it('never takes the usual base when another base is stated', () => {
    expect(findShape('GE 10W A19 LED 2700K Frosted Bi-Pin Light Bulb 1 Pk')).toEqual({ value: 'other', baseInferred: false, code: 'A19' })
    expect(valueOf('G25 Globe LED Light Bulb Candelabra E12')).toBe('other')
    expect(valueOf('A19 LED Light Bulb GU24 Base')).toBe('other')
  })

  it('needs a stated base for a shape sold on several', () => {
    expect(findShape('GE 15W Crystal Clear Bent Tip Bulb')).toEqual({ value: null, baseInferred: false, code: null })
    expect(findShape('40-Watt Equivalent B11 Dimmable Filament LED Light Bulb')).toEqual({ value: null, baseInferred: false, code: 'B11' })
    expect(valueOf('Moonrays 20W 12V Clear MR-16 Halogen Light Bulb')).toBeNull()
    expect(valueOf('GE 40W PAR16 Clear Halogen Indoor Floodlight')).toBeNull()
    expect(valueOf('GE 40W G16.5 Soft White Decorative Bulb 2 Pk')).toBeNull()
  })

  it("reads GE's decorative codes and the tip of a candle bulb", () => {
    expect(valueOf('GE 4W Relax LED CAC Soft White Clear Bent Tip Decorative Bulbs 2 Pk')).toBe('ca_e12')
    expect(valueOf('GE LED 5W CAC Bent Tip SW 2ct')).toBe('ca_e12')
    expect(valueOf('GE 5W LED BM Soft White Clear Blunt Tip Medium Base Decorative Bulbs 2 Pk')).toBe('b_e26')
    expect(valueOf('GE Reveal 40W Equivalent LED BC Blunt Tip Candelabra Bulbs 2 Pk')).toBe('b_e12')
    expect(valueOf('GE 40W Ceiling Fan Bulb Flame Tip Candelabra 2 Pk')).toBe('f_e12')
    expect(valueOf('GE Inc 40W Flame Tip F15 Amber E26 2ct')).toBe('f_e26')
    expect(findShape('GE Reveal 40W Incandescent B10 Blunt Tip Candelabra Bulbs 4 Pk')).toEqual({ value: 'b_e12', baseInferred: false, code: 'B10' })
  })

  it('reads the neck of a PAR30 when it is given', () => {
    expect(findShape('GE 75W Equivalent PAR30 Long Neck LED Daylight Outdoor Floodlight')).toEqual({ value: 'par30l_e26', baseInferred: true, code: 'PAR30L' })
    expect(valueOf('GE 75W Equivalent PAR30 Short Neck LED Soft White Dimmable Outdoor Floodlight')).toBe('par30s_e26')
    expect(valueOf('75-Watt Equivalent PAR30L Dimmable LED Flood Light Bulb')).toBe('par30l_e26')
    expect(valueOf('75-Watt Equivalent PAR30 Dimmable LED Flood Light Bulb')).toBe('par30_e26')
  })

  it('reads a GU10 bulb by its base, whatever its shape', () => {
    expect(findShape('GE 5.5W LED GU10 Bright White Indoor Floodlight Light Bulb 1 Pk')).toEqual({ value: 'gu10', baseInferred: false, code: null })
    expect(valueOf('50-Watt Equivalent MR16 GU10 Dimmable LED Light Bulb')).toBe('gu10')
    expect(valueOf('PAR16 GU10 LED Light Bulb')).toBe('gu10')
  })

  it('marks a shape or base outside the vocabulary as other', () => {
    expect(valueOf('GE Edison 40W G9 Halogen Low Voltage Light Bulb')).toBe('other')
    expect(valueOf('GE Edison 35W G8 Halogen Bulb')).toBe('other')
    expect(valueOf('GE Edison 75W T4 Halogen Light Bulb Clear')).toBe('other')
    expect(valueOf('GE 7.5W S11 Night Light Clear')).toBe('other')
    expect(valueOf('GE 15W T7N Appliance Intermediate Base Light Bulb')).toBe('other')
    expect(valueOf('300-Watt PS35 Clear Mogul Base Light Bulb')).toBe('other')
    expect(valueOf('GE 25W R16 Incandescent Soft White Indoor Spotlight')).toBe('other')
    expect(valueOf('LED Bulb E39 Mogul Base')).toBe('other')
  })

  it('reports several shapes as multiple', () => {
    expect(valueOf('LED Light Bulb Variety Pack A19 and BR30')).toBe('multiple')
  })

  it('says nothing when no shape is named', () => {
    expect(findShape('GE 60W LED Soft White Light Bulb 4 Pk')).toEqual({ value: null, baseInferred: false, code: null })
    expect(valueOf('GT-Lite 100W 120V E26 LED Bulb')).toBeNull()
    expect(valueOf('LED Bulb E26 or E12')).toBeNull()
  })

  it('settles no size for a shape whose stated bases disagree', () => {
    expect(findShape('B11 LED Bulb E12 or E26')).toEqual({ value: null, baseInferred: false, code: 'B11' })
  })

  it('does not read a code inside another word or number, or a one-digit code', () => {
    expect(valueOf('Class A1 LED Light Bulb')).toBeNull()
    expect(valueOf('Model A19X LED')).toBeNull()
    expect(valueOf('Model BR300 LED')).toBeNull()
    expect(valueOf('Fits F32T8 Fixtures')).toBeNull()
  })
})
