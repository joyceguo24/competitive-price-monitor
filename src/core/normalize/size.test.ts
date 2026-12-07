import { describe, expect, it } from 'vitest'
import { findSizes, sizesFromSpecValue } from './size'

const sizesOf = (title: string) => findSizes(title).sizes

describe('findSizes', () => {
  it.each([
    ['MAX AA Batteries (36-Pack), Double A Alkaline Batteries', ['AA']],
    ['MAX AAA Batteries (16-Pack), Triple A Alkaline Batteries', ['AAA']],
    ['Energizer AAAA Alkaline Batteries (2-Pack)', ['AAAA']],
    ['Coppertop Alkaline AA Double A Batteries for Consumer Electronics (4-Pack)', ['AA']],
    ['Alkaline Eco-Friendly AA 96PK Batteries', ['AA']],
    ['60 of AA Alkaline Batteries With Reclosable Box', ['AA']],
    ['HDX 9V 12-Pack PDQ', ['9V']],
    ['9-Volt Alkaline Battery (12-Pack)', ['9V']],
    ['High Energy 9V Batteries (2-Pack), Alkaline 9 Volt Batteries', ['9V']],
    ['Kidde 9-Volt Smoke Detector Replacement Batteries', ['9V']],
    ['CR2032 3-Volt Lithium Coin Battery with Child Safety Features for Apple AirTag and Key Fobs (4-Pack)', ['CR2032']],
    ['2032 Batteries (2 Pack), 3V Lithium Coin Batteries', ['CR2032']],
    ['2016 Batteries (2-Pack), 3V Lithium Coin Batteries', ['CR2016']],
    ['2025 Lithium Coin Batteries (6-Pack)', ['CR2025']],
    ['2450 Lithium Coin Battery, 2 Pack', ['CR2450']],
    ['CR1632 Battery (1-Pack), 3V Lithium Coin Battery', ['CR1632']],
    ['CR2 Lithium Batteries (2-Pack), 3V Photo Batteries', ['CR2']],
    ['CR123 3-Volt High Power Lithium Battery for Flashlights (6-Pack)', ['CR123A']],
    ['3-Volt 123 Lithium Battery (6-Pack)', ['CR123A']],
    ['Energizer 123 Lithium Batteries (2-Pack)', ['CR123A']],
    ['Energizer A76 LR44 Alkaline Button Batteries (2-Pack)', ['LR44']],
    ['303/357/76 1.5-Volt Silver Oxide Button Battery for Watches (3-Pack)', ['SR44']],
    ['357/303 Batteries (3-Pack), 1.5V Silver Oxide Button Cell Batteries', ['SR44']],
    ['A23 Batteries (2-Pack), 12V Miniature Alkaline Specialty Batteries', ['23A']],
    ['Coppertop Specialty A23 Batteries for Key Fobs, Car Alarms, and GPS Trackers (2-Pack)', ['23A']],
    ['C Alkaline Battery (12 per Pack)', ['C']],
    ['MAX C Batteries (16-Pack), C Cell Alkaline Batteries', ['C']],
    ['Master Cell Long-Lasting C-Cell Alkaline Manganese Battery (2-Pack)', ['C']],
    ['High Energy D Batteries (2 Pack), Alkaline D Cell Batteries for Household Use', ['D']],
    ['Energizer N Alkaline Batteries (2-Pack)', ['N']],
    ['Energizer Recharge Power Plus Rechargeable NiMH AA Batteries (4-Pack)', ['AA']],
    // Plurals, a count glued on, and the hyphenated names.
    ['Energizer AAs 24 Pack', ['AA']],
    ["Duracell AAA's (8-Pack)", ['AAA']],
    ['Alkaline Batteries 4xAA', ['AA']],
    ['4 x AAA Alkaline Batteries', ['AAA']],
    ['Double-A Alkaline Batteries (8-Pack)', ['AA']],
    ['Triple-A Batteries', ['AAA']],
    // A connector is not a size.
    ['USB C Rechargeable AA Lithium Batteries 4 Pack', ['AA']],
    ['Type C Rechargeable AA Batteries 1.5V 8 Pack', ['AA']],
    ['Size C Alkaline Batteries (4-Pack)', ['C']],
  ] as const)('%j -> %j', (title, expected) => {
    expect(sizesOf(title)).toEqual(expected)
    expect(findSizes(title).hasOther).toBe(false)
  })

  it.each([
    ['Coppertop C and D Alkaline Batteries for Household Devices (8-Pack)', ['C', 'D']],
    ['Coppertop Power Boost AA and AAA Alkaline Batteries (48-Pack), Triple A and Double A Batteries', ['AAA', 'AA']],
    ['Battery Multipack (AAA 24ct, AA 24ct, and CR2032 4ct)', ['CR2032', 'AAA', 'AA']],
  ] as const)('finds every size of an assortment: %j', (title, expected) => {
    expect([...sizesOf(title)].sort()).toEqual([...expected].sort())
  })

  it.each([
    // A letter that is part of a model number, a connector or a voltage is not a size.
    ['Zithion-X AA USB-C Rechargeable Lithium-Ion Batteries (4-Pack)', ['AA']],
    ['7.2V NIMH 1800mAh Medical Battery 6AA', []],
    ['4.8-Volt NICAD 350 mAh Emergency Lighting Battery AAA300', []],
    ['6V NIMH 1600mAh Custom Packs Battery 5HR-AAC', []],
    ['9.6V NICAD 800mAh Time Clock Battery AJR-111000', []],
    ['9.6v 1600mAh NiMH BUTTERFLY AIRSOFT BATTERY FOR TR16 A3-DST + CHARGER', []],
    ['12-Volt 10 Ah F2 Terminal Sealed Lead Acid (SLA) AGM Rechargeable Battery', []],
    ['14.4v Battery for Roomba Discovery 400 410 418 4000 APS 4905 - 2 Pack', []],
    ['RM Series 2100 mAh Lithium-Ion Battery', []],
    ['3-Volt 68 mAh Lithium Coin 5 Tear Strip', []],
    ['Battery for Motorola PRO1150, SP10, SP21 (3-Pack)', []],
    ['HNN9044 Replacement for Motorola HNN9056, HNN9056a - 3 Pack', []],
    ['7.2V NIMH 3800mAh Fire Alarm Communicator Battery 6PHH4/3A3600-S-D22', []],
    ['Type D Fire Extinguisher', []],
    ['Vitamin C Serum', []],
  ] as const)('does not read a size into %j', (title, expected) => {
    expect(sizesOf(title)).toEqual(expected)
  })

  it('reads a bare coin number only beside the word coin or lithium', () => {
    expect(sizesOf('2032 Batteries (2 Pack)')).toEqual([])
    expect(sizesOf('Lithium Battery 2032 mAh')).toEqual([])
  })

  it('reads a hearing-aid number only on a hearing-aid or zinc-air cell', () => {
    expect(findSizes('Energizer 13 Pack Value Box')).toEqual({ sizes: [], hasOther: false })
  })

  it('reads 357 and 303 only on a silver oxide or button cell', () => {
    expect(sizesOf('357 Magnum Holster')).toEqual([])
  })

  it.each([
    '2/3 AAA Ni-CD Replacement Solar Rechargeable Batteries, Set of 4',
    'CR2477 Lithium Coin Battery (1-Pack)',
    '1/2 AA Lithium Battery',
    'Hearing Aid Batteries Size 312 Zinc Air (60-Pack)',
    'Size 10 Hearing Aid Batteries',
  ])('reports a size outside the vocabulary: %j', (title) => {
    const found = findSizes(title)
    expect(found.sizes).toEqual([])
    expect(found.hasOther).toBe(true)
  })
})

describe('sizesFromSpecValue', () => {
  it.each([
    ['AA', ['AA'], false],
    ['9-volt', ['9V'], false],
    ['C', ['C'], false],
    ['D', ['D'], false],
    ['N', ['N'], false],
    ['CR2032', ['CR2032'], false],
    ['AA,AAA', ['AA', 'AAA'], false],
    ['123', ['CR123A'], false],
    ['357', ['SR44'], false],
    ['6V Lantern', [], true],
    ['18650', [], true],
    ['CR2477', [], true],
    ['', [], false],
    // The row may wrap the size in words.
    ['Size C', ['C'], false],
    ['D Size', ['D'], false],
    ['D Cell', ['D'], false],
    ['AA Batteries', ['AA'], false],
    ['Double-A', ['AA'], false],
    ['Triple-A', ['AAA'], false],
    ['C & D', ['C', 'D'], false],
    // Words alone state nothing: the next source is asked.
    ['Specialty', [], false],
    ['Other', [], false],
    ['AA, Other', ['AA'], false],
  ] as const)('%j -> %j', (value, sizes, hasOther) => {
    expect(sizesFromSpecValue(value)).toEqual({ sizes, hasOther })
  })
})

describe('sizes Fleet Farm names (normalizer version 6)', () => {
  it.each([
    ['Energizer 1216 Lithium Coin Battery - 1 Pk', ['CR1216']],
    ['Duracell DL123A Lithium 3V Battery', ['CR123A']],
    ['Duracell MN 21/23 12V Alkaline Battery - 2 Pk', ['23A']],
    ['Heath Zenith 21/23 12-Volt Replacement Battery', ['23A']],
    ['Energizer 364 Silver Oxide Button Battery - 1 Pk', ['SR621']],
    ['Energizer 377 Silver Oxide Button Cell Battery - 1 Pk', ['SR626']],
    ['Energizer 379 Silver Oxide Button Battery - 1 Pk', ['SR521']],
    ['Energizer 389 Silver Oxide Button Battery - 1 Pk', ['SR1130']],
    ['Energizer 392 Silver Oxide Button Cell Battery - 1 Pk', ['SR41']],
    ['Maxell SR626SW Watch Battery', ['SR626']],
    ['Powermax C ACDelco Alkaline Batteries - 2 Pk', ['C']],
    ['Powermax D ACDelco Alkaline Batteries - 2 Pk', ['D']],
    ['Energizer N 1.5V Alkaline Small Batteries - 2 Pk', ['N']],
  ] as const)('%s -> %j', (title, sizes) => {
    expect(findSizes(title).sizes).toEqual(sizes)
  })

  it('reads 21/23 as a size only standing alone, not inside a date or a run of fractions', () => {
    expect(findSizes('Wireless Doorbell Kit, Lithium Battery Included, 11/21/23 Edition').sizes).toEqual([])
    expect(findSizes('21/23/25 Alkaline Battery Assortment').sizes).toEqual([])
  })

  it('reads a watch-cell number only on a silver oxide, button or watch cell', () => {
    expect(findSizes('377 Piece Socket Set').sizes).toEqual([])
    expect(findSizes('Model 392 Flashlight').sizes).toEqual([])
    expect(findSizes('1216 Lumen Headlamp').sizes).toEqual([])
  })
})
