import { describe, expect, it } from 'vitest'
import { BRANDS, resolveBrand, resolveLine } from './brands'
import { decodeModel } from './model-decode'

describe('resolveBrand', () => {
  it.each([
    ['Energizer', 'MAX AA Batteries (36-Pack)', 'energizer'],
    ['MIGHTY MAX BATTERY', '12-Volt 10 Ah Sealed Lead Acid Battery', 'mighty-max-battery'],
    ['Mighty Max Battery', '100-Watt Solar Panel', 'mighty-max-battery'],
    ['  duracell® ', 'Coppertop AA Battery (8-Pack)', 'duracell'],
    ['GoGreen Power', 'AA Alkaline Battery (24 per Pack)', 'gogreen-power'],
  ] as const)('knows %j', (brandRaw, title, key) => {
    expect(resolveBrand(brandRaw, title)).toEqual({ value: key, source: 'structured_data', is_known: true })
  })

  it('falls back to a known brand at the start of the title', () => {
    expect(resolveBrand(null, 'Energizer MAX Alkaline AA Batteries (36-Pack)')).toEqual({ value: 'energizer', source: 'title', is_known: true })
    expect(resolveBrand('', 'Duracell Coppertop 9V Battery, 2 Pack')).toEqual({ value: 'duracell', source: 'title', is_known: true })
  })

  it('does not take a brand from the middle of a title', () => {
    expect(resolveBrand(null, '7.5V 600mAh Battery for Motorola SPIRIT 2-Way Radio')).toEqual({ value: null, source: 'none', is_known: false })
    expect(resolveBrand(null, 'Energizers of the world')).toEqual({ value: null, source: 'none', is_known: false })
  })

  it('keeps a brand the dictionary lacks, cleaned up and marked unknown', () => {
    expect(resolveBrand('Acme  Cells™', 'AA Batteries')).toEqual({ value: 'acme cells', source: 'structured_data', is_known: false })
  })

  it('reads the word a retailer writes for no brand as no brand, and then looks at the title', () => {
    const none = { value: null, source: 'none', is_known: false }
    // As two Home Depot product pages gave it on 27 November 2026; the search had named no brand for either.
    expect(resolveBrand('Unbranded', '2016 Batteries (2 Pack), 3V Lithium Coin Batteries')).toEqual(none)
    expect(resolveBrand(' UNBRANDED ', 'AA USB Rechargeable Lithium Batteries (4-Pack)')).toEqual(none)
    expect(resolveBrand('Unbranded', 'Energizer 2016 Batteries (2 Pack)')).toEqual({ value: 'energizer', source: 'title', is_known: true })
    // A brand whose name only contains the word is a brand.
    expect(resolveBrand('Unbranded Power Co', 'AA Batteries')).toEqual({ value: 'unbranded power co', source: 'structured_data', is_known: false })
  })

  it('has no two brands sharing a key or a spelling', () => {
    const keys = BRANDS.map((brand) => brand.key)
    const spellings = BRANDS.flatMap((brand) => brand.aliases)
    expect(new Set(keys).size).toBe(keys.length)
    expect(new Set(spellings).size).toBe(spellings.length)
  })
})

describe('resolveLine', () => {
  it.each([
    ['energizer', 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries', 'max', 'standard', 'alkaline'],
    // MAX Plus is a line of its own, sold above MAX: it must not be read as MAX.
    ['energizer', 'Energizer MAX Plus AA Batteries (8-Pack), Double A Alkaline Batteries', 'max-plus', 'premium', 'alkaline'],
    ['energizer', 'Max Plus Advanced Alkaline AAA Batteries (16-Pack)', 'max-plus', 'premium', 'alkaline'],
    ['energizer', 'Energizer MAX-Plus AA Batteries (4-Pack)', 'max-plus', 'premium', 'alkaline'],
    ['energizer', 'Energizer MAX+ AA Batteries (4-Pack)', 'max-plus', 'premium', 'alkaline'],
    ['energizer', 'Ultimate Lithium AA Batteries (4-Pack), 1.5V Lithium Double A Batteries', 'ultimate-lithium', 'premium', 'lithium_primary'],
    ['energizer', 'Ultimate AAA Lithium Batteries Consumer Electronics Flashlight 8-Pack', 'ultimate-lithium', 'premium', 'lithium_primary'],
    ['energizer', 'Power Plus Rechargeable AA Batteries (4-Pack), Double A Rechargeable Batteries', 'recharge-power-plus', 'standard', 'nimh'],
    ['energizer', 'Energizer Recharge Universal Rechargeable NiMH AA Batteries (8-Pack)', 'recharge-universal', 'standard', 'nimh'],
    ['duracell', 'Coppertop Power Boost AA Alkaline Batteries for Household Devices (24-Pack)', 'coppertop', 'standard', 'alkaline'],
    ['duracell', 'AAA CopperTop Alkaline Batteries (8-Pack)', 'coppertop', 'standard', 'alkaline'],
    ['duracell', 'Duracell Optimum Alkaline AA Batteries (12-Pack)', 'optimum', 'premium', 'alkaline'],
    ['rayovac', 'Fusion AA Batteries (16-Pack)', 'fusion', 'premium', 'alkaline'],
    ['rayovac', 'High Energy C Cell Alkaline Batteries Household Use 2-Pack', 'high-energy', 'standard', 'alkaline'],
    ['panasonic', 'eneloop pro AAA High Capacity Ni-MH Rechargeable Batteries (8-Pack)', 'eneloop-pro', 'premium', 'nimh'],
    ['panasonic', 'Eneloop AA NIMH rechargeable batteries (12-pack)', 'eneloop', 'standard', 'nimh'],
    ['panasonic', 'Platinum Power AA Alkaline Batteries (48-Pack)', 'platinum-power', 'unknown', 'alkaline'],
    ['acdelco', 'AAA Super Alkaline Battery, 10-Years Shelf Life (300-Packs)', 'super-alkaline', 'unknown', 'alkaline'],
  ] as const)('%s: %j -> %s', (brand, title, key, tier, chemistry) => {
    expect(resolveLine(brand, title)).toEqual({ key, tier, chemistry })
  })

  it.each([
    ['energizer', '2032 Batteries (2 Pack), 3V Lithium Coin Batteries'],
    ['duracell', 'CR2032 3-Volt Lithium Coin Battery (4-Pack)'],
    ['hdx', 'AA Alkaline Battery (60-Pack)'],
    ['no-such-brand', 'MAX AA Batteries'],
    [null, 'MAX AA Batteries'],
  ] as const)('finds no line for %s: %j', (brand, title) => {
    expect(resolveLine(brand, title)).toBeNull()
  })

  it('does not read a line name inside another word', () => {
    expect(resolveLine('energizer', 'Maximum Power AA Batteries')).toBeNull()
  })
})

describe('decodeModel', () => {
  it.each([
    ['energizer', 'E91BP-24', { size: 'AA', chemistry: 'alkaline' }],
    ['energizer', 'e92lp-16', { size: 'AAA', chemistry: 'alkaline' }],
    ['energizer', 'E93BP-4', { size: 'C', chemistry: 'alkaline' }],
    ['energizer', 'E95BP-4', { size: 'D', chemistry: 'alkaline' }],
    ['energizer', '522BP-2', { size: '9V', chemistry: 'alkaline' }],
    ['energizer', 'L91SBP-4', { size: 'AA', chemistry: 'lithium_primary' }],
    ['energizer', 'L92PFP-8', { size: 'AAA', chemistry: 'lithium_primary' }],
    ['energizer', 'NH15BP-8', { size: 'AA', chemistry: 'nimh' }],
    ['energizer', 'NH12BP-4', { size: 'AAA', chemistry: 'nimh' }],
    ['rayovac', '815-8TFUS', { size: 'AA', chemistry: 'alkaline' }],
    ['rayovac', '824-4T', { size: 'AAA', chemistry: 'alkaline' }],
    ['hdx', '7151-60PDQ', { size: 'AA', chemistry: 'alkaline' }],
    ['hdx', '7171-24PDQ', { size: 'AAA', chemistry: 'alkaline' }],
    ['hdx', '7181-12PDQ', { size: '9V', chemistry: 'alkaline' }],
    ['hdx', '7111-12PDQ', { size: 'D', chemistry: 'alkaline' }],
  ] as const)('%s %s', (brand, model, expected) => {
    expect(decodeModel(brand, model)).toEqual(expected)
  })

  it.each([
    ['hdx', '7151712032'],
    ['hdx', '004133305763'],
    ['energizer', '2032BP-6'],
    ['energizer', 'E9'],
    ['duracell', 'E91BP-24'],
    ['energizer', null],
    [null, 'E91BP-24'],
  ] as const)('decodes nothing from %s %s', (brand, model) => {
    expect(decodeModel(brand, model)).toBeNull()
  })
})
