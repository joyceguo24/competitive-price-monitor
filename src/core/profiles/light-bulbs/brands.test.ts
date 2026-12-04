import { describe, expect, it } from 'vitest'
import { BRANDS, brandHasLines, resolveBrand, resolveLine } from './brands'

describe('resolveBrand', () => {
  it.each([
    ['GE', 'ge'],
    ['GE Lighting', 'ge'],
    ['General Electric', 'ge'],
    ['Cync', 'ge'],
    ['Feit Electric', 'feit-electric'],
    ['Philips', 'philips'],
    ['Philips Hue', 'philips-hue'],
    ['EcoSmart', 'ecosmart'],
    ['Commercial Electric', 'commercial-electric'],
    ['SATCO', 'satco'],
    ['GT-Lite', 'gt-lite'],
    ['Sylvania', 'sylvania'],
    ['Cree', 'cree-lighting'],
  ])('reads the brand field %s', (brandRaw, key) => {
    expect(resolveBrand(brandRaw, 'A19 LED Light Bulb')).toEqual({ value: key, source: 'structured_data', is_known: true })
  })

  it('keeps a brand the dictionary lacks, marked unknown', () => {
    expect(resolveBrand('  Luxrite ', 'A19 LED Light Bulb')).toEqual({ value: 'luxrite', source: 'structured_data', is_known: false })
  })

  it('reads a known brand opening the title when the brand field is empty or names none', () => {
    expect(resolveBrand(null, 'GE 60W LED Soft White Light Bulb 4 Pk')).toEqual({ value: 'ge', source: 'title', is_known: true })
    expect(resolveBrand('Unbranded', 'Sylvania A19 Soft White LED Light Bulbs 2 Pk')).toEqual({ value: 'sylvania', source: 'title', is_known: true })
    expect(resolveBrand(null, 'Philips Hue White A19 LED Smart Bulb')).toEqual({ value: 'philips-hue', source: 'title', is_known: true })
    expect(resolveBrand('', 'GE')).toEqual({ value: 'ge', source: 'title', is_known: true })
  })

  it('reads no brand from a title that does not open with one', () => {
    expect(resolveBrand(null, '60-Watt Equivalent A19 LED Light Bulb')).toEqual({ value: null, source: 'none', is_known: false })
    expect(resolveBrand(null, 'Gentle A19 LED Light Bulb')).toEqual({ value: null, source: 'none', is_known: false })
  })
})

describe('resolveLine', () => {
  it.each([
    ['Relax HD 60-Watt Equivalent A19 Dimmable LED Light Bulb Soft White (4-Pack)', 'relax-hd', 'premium', '2700k'],
    ['GE 65W Equivalent BR30 Relax LED HD Soft White Dimmable Indoor Bulb 2 Pk', 'relax-hd', 'premium', '2700k'],
    ['GE 13.5W LED A19 Refresh HD Daylight Frosted Light Bulbs 2 Pk', 'refresh-hd', 'premium', '5000k'],
    ['GE 6W A19 Relax LED 2700K Light Bulbs 4 Pk', 'relax', 'standard', '2700k'],
    ['GE 17W A21 Refresh LED 5000K Light Bulbs 2 Pk', 'refresh', 'standard', '5000k'],
    ['GE 12.5W LED A21 Reveal HD Color Enhancing Frosted General Purpose Light Bulbs 2 Pk', 'reveal-hd', 'premium', null],
    ['GE Reveal 60W Equivalent LED Light Bulb 2 Pk', 'reveal', 'premium', null],
    ['GE Basic LED 60W Daylight A19 Lightbulbs 4 Pack', 'basic', 'economy', null],
    ['GE C-Sleep Tunable White LED A19 Gen 2 Bulbs 2 Pk', 'cync', 'unknown', null],
  ])('reads a GE line in %s', (title, key, tier, colour) => {
    expect(resolveLine('ge', title)).toEqual({ key, tier, colour })
  })

  it("reads other makers' lines", () => {
    expect(resolveLine('philips', 'Ultra Definition 60-Watt Equivalent A19 LED Light Bulb')).toEqual({ key: 'ultra-definition', tier: 'premium', colour: null })
    expect(resolveLine('feit-electric', '100-Watt Equivalent A21 Enhance LED Light Bulb')).toEqual({ key: 'enhance', tier: 'premium', colour: null })
    expect(resolveLine('sylvania', 'TruWave Natural Series A19 LED')?.key).toBe('truwave')
  })

  it('reads no line for no brand, an unknown brand, a brand without lines or a title naming none', () => {
    expect(resolveLine(null, 'Relax HD A19')).toBeNull()
    expect(resolveLine('luxrite', 'Relax HD A19')).toBeNull()
    expect(resolveLine('ecosmart', 'Relax HD A19')).toBeNull()
    expect(resolveLine('ge', 'GE 60W LED Soft White Light Bulb 4 Pk')).toBeNull()
    expect(resolveLine('ge', 'GE Relaxing A19')).toBeNull()
  })

  it('says which brands it lists lines for, so only their products without a line are counted', () => {
    for (const key of ['ge', 'philips', 'feit-electric', 'sylvania']) expect(brandHasLines(key)).toBe(true)
    for (const key of ['ecosmart', 'satco', 'luxrite', null]) expect(brandHasLines(key)).toBe(false)
  })

  it('lists each brand once, with canonical aliases', () => {
    const keys = BRANDS.map((entry) => entry.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const entry of BRANDS) for (const alias of entry.aliases) expect(alias).toBe(alias.toLowerCase().trim())
  })
})
