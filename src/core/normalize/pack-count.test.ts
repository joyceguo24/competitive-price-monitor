import { describe, expect, it } from 'vitest'
import { findPackCount } from './pack-count'

describe('findPackCount', () => {
  it.each([
    ['MAX AA Batteries (36-Pack), Double A Alkaline Batteries', 36],
    ['MAX AAA Batteries (36 Pack), Triple A Alkaline Batteries Household Use', 36],
    ['Ultimate Lithium AA Batteries (16-Count), 1.5-Volt Lithium Double A Batteries', 16],
    ['Battery Pack AAA 24-ct', 24],
    ['Alkaline Eco-Friendly AA 96PK Batteries', 96],
    ['AA Alkaline Battery 24pk', 24],
    ['Pack of 24 AA Batteries', 24],
    ['AA Alkaline Battery (24 per Pack)', 24],
    ['60 of AA Alkaline Batteries With Reclosable Box', 60],
    ['AA Smoke Detectors Batteries, Manufacture Approved, 2-Year Warranty, 40-Batteries Total', 40],
    ['AAA Super Alkaline Battery, 10-Years Shelf Life with Recloseable Packaging (300-Packs)', 300],
    ['CR2032 3V Lithium Battery, 2 Count Pack, Bitter Coating Helps Discourage Swallowing', 2],
    ['2/3 AAA Ni-CD Replacement Solar Rechargeable Batteries for Garden Lights, Set of 4', 4],
    ['2032 Batteries (2 Pack), 3V Lithium Coin Batteries', 2],
    ['HDX 9V 12-Pack PDQ', 12],
    ['HNN9044 Walkie Talkie Replacement For HNN9044-3 Pack', 3],
    ['Lithium CR2032 Batteries (20-Count)', 20],
    ['CR2450 Battery (1-Pack), 3V Lithium Coin Battery', 1],
    // Packs of packs: the count is the total.
    ['AA Batteries, 2 packs of 12', 24],
    ['MAX AA Batteries (36-Pack), Double A Alkaline Batteries 2 -Pack, 72- Count for Household Use', 72],
    ['MAX AA Batteries (36-Pack), Double A Alkaline Batteries 3 Pack, 108 Count for Household Use', 108],
    ['Energizer AA Batteries 2 x 12 Pack', 24],
    ['Energizer AA Batteries (2 Pack) x 6', 12],
    ['Duracell AA Batteries, Pack of 2 (24 count each)', 48],
    ['AA Batteries 100-Pack (4 x 25)', 100],
    // A count stated as a number of cells of a size, or per pack.
    ['Duracell Coppertop 24 AA Batteries', 24],
    ['Energizer 2 AA Batteries', 2],
    ['4 x AAA Alkaline Batteries', 4],
    ['Alkaline Batteries 4xAA', 4],
    ['Quick Charger with 4 AAA eneloop Rechargeable Batteries Included', 4],
    ['Procell AA Alkaline Batteries 24/Box', 24],
    ['Rayovac D Batteries, 4/Pack', 4],
    // A named pack with its count after it, and a strip of coin cells.
    ['Energizer MAX AA Batteries Value Pack 48', 48],
    ['AA Alkaline Batteries, Bulk Pack of 100', 100],
    ['Duracell AAA Family Pack 24', 24],
    ['3-Volt 68 mAh Lithium Coin 5 Tear Strip', 5],
    ['CR2032 Lithium Coin Batteries 5-Tear Strip', 5],
    ['Lithium Coin Batteries, Tear Strip of 5', 5],
    ['Energizer AA Batteries Value Pack 48 Count', 48],
    ['Energizer AA Batteries (Value Pack 48)', 48],
    // A count after a hyphen, with its pack word apart.
    ['14.4v Battery for iRobot Roomba Vacuum Cleaner-2 Pack', 2],
  ] as const)('%j -> %i', (title, expected) => {
    expect(findPackCount(title)).toEqual({ kind: 'count', value: expected })
  })

  it.each([
    // A voltage, a capacity, a model number or a feature is never a count.
    'Kidde 9-Volt Smoke Detector Replacement Batteries',
    '3-Volt Alkaline 2500 mAh Door Lock Battery T83323',
    '12-Volt 10 Ah F2 Terminal Sealed Lead Acid (SLA) AGM Rechargeable Battery',
    'Marine Battery Charger 3-Bank 10A 12V Onboard Boat Charger',
    '3-in-1 Range Extender Wireless Charger Station',
    '9-Volt Super Alkaline Battery, 7-Years Shelf Life with Reclosable Packaging',
    'eneloop pro Power Pack Includes 8AA, 2AAA Ni-MH Rechargeable Batteries',
    'Lithium Polymer Rechargeable Battery Pack for FL60R LED Headlamps',
    '8.4V NIMH 2300mAh Custom Packs Battery AA-EZBATT',
    // "Pack" followed by a capacity, a voltage or a model number is not a count.
    'NiMH Battery Pack 2000 mAh',
    'Value Pack 12V Lantern Battery',
    'Rechargeable Battery Value Pack 3000mAh',
    'Power Pack 18650',
    // After a named pack, only a number that ends the title or is followed by a count word is a count.
    'Energizer Value Pack 9-Volt Batteries',
    'Value Pack 12-Volt Lantern Battery',
    'Value Pack 2032 Lithium Coin Batteries',
    'Flashlight Value Pack 2000 Lumens',
    'Value Pack 10 Hours Runtime Lantern Battery',
    'Lithium Coin Batteries Value Pack 2032',
    // A count inside a model number is not read.
    'HDX AA Batteries 7151-60PK',
    'Energizer E91BP-24ct',
    'AA Alkaline 1.5 Volt Batteries',
    '',
  ])('finds no count in %j', (title) => {
    expect(findPackCount(title)).toEqual({ kind: 'none' })
  })

  it.each([
    ['Battery Multipack (AAA 24ct, AA 24ct, and CR2032 4ct)', [4, 24]],
    ['AA Batteries (36-Pack), 2-Pack', [2, 36]],
    // "24 Count (Pack of 2)" may be 24 cells or 48.
    ['Duracell AA Batteries 24 Count (Pack of 2)', [2, 24]],
    // Bonus cells: the total is not stated.
    ['Rayovac Fusion AA Batteries 12 Pack Plus 4 Bonus', [4, 12]],
    ['AA Batteries 20 + 4 Bonus Pack', [4]],
    ['AA Batteries, 2 packs of 12, 36 Count', [24, 36]],
    ['AA Batteries 24 count each, 48 Count, Pack of 2', [2, 24, 48]],
  ] as const)('reports signals that disagree instead of choosing: %j', (title, values) => {
    expect(findPackCount(title)).toEqual({ kind: 'ambiguous', values })
  })
})
