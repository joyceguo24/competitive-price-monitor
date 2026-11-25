import { describe, expect, it } from 'vitest'
import { chemistryOfSize, findCapacityMah, findChemistry, findRechargeable, isRechargeableChemistry, settleLithium } from './chemistry'

describe('findChemistry', () => {
  it.each([
    ['MAX AA Batteries (36-Pack), Double A Alkaline Batteries', 'alkaline'],
    ['Energizer Recharge Power Plus Rechargeable NiMH AA Batteries (4-Pack)', 'nimh'],
    ['eneloop Ni-MH AAA Rechargeable Batteries (12-Pack)', 'nimh'],
    ['Zithion-X AA USB-C Rechargeable Lithium-Ion Batteries (4-Pack)', 'li_ion'],
    ['Lithium Polymer Rechargeable Battery Pack', 'li_ion'],
    ['357/303 Batteries (3-Pack), 1.5V Silver Oxide Button Cell Batteries', 'silver_oxide'],
    ['Hearing Aid Zinc-Air Batteries Size 312', 'zinc_air'],
    ['Heavy Duty AA Batteries', 'zinc_carbon'],
    ['Carbon Zinc D Batteries', 'zinc_carbon'],
    ['Ultimate Lithium AA Batteries (8-Pack), 1.5V Lithium Double A Batteries', 'lithium'],
    ['AA USB Rechargeable Lithium Batteries (4-Pack)', 'lithium'],
    ['Lithium', 'lithium'],
    ['HDX 9V 12-Pack PDQ', 'unknown'],
    ['3.6-Volt NICAD 800 mAh Emergency Lighting Battery', 'unknown'],
  ] as const)('%j -> %s', (text, expected) => {
    expect(findChemistry(text)).toBe(expected)
  })
})

describe('settleLithium', () => {
  it('names the chemistry of a plain "lithium" from whether the cell is rechargeable', () => {
    expect(settleLithium('lithium', 'yes')).toBe('li_ion')
    expect(settleLithium('lithium', 'no')).toBe('lithium_primary')
    expect(settleLithium('lithium', 'unknown')).toBe('unknown')
  })

  it('leaves every other chemistry alone', () => {
    expect(settleLithium('alkaline', 'yes')).toBe('alkaline')
    expect(settleLithium('unknown', 'no')).toBe('unknown')
  })
})

describe('findRechargeable', () => {
  it.each([
    ['Power Plus Rechargeable AA Batteries (4-Pack)', 'yes'],
    ['HDX AA Alkaline Non-Rechargeable Battery Consumer Electronics 60-Pack', 'no'],
    ['Alkaline Nonrechargeable Battery', 'no'],
    ['AA Lithium Batteries, Not Rechargeable, 4 Pack', 'no'],
    ['Not-Rechargeable Alkaline', 'no'],
    ['Energizer Recharge Universal NiMH AA', 'yes'],
    ['MAX AA Batteries (36-Pack)', 'unknown'],
    ['Yes', 'yes'],
    ['no', 'no'],
  ] as const)('%j -> %s', (text, expected) => {
    expect(findRechargeable(text)).toBe(expected)
  })
})

describe('isRechargeableChemistry', () => {
  it.each([
    ['alkaline', 'no'],
    ['lithium_primary', 'no'],
    ['zinc_carbon', 'no'],
    ['silver_oxide', 'no'],
    ['zinc_air', 'no'],
    ['nimh', 'yes'],
    ['li_ion', 'yes'],
    ['unknown', 'unknown'],
  ] as const)('%s -> %s', (chemistry, expected) => {
    expect(isRechargeableChemistry(chemistry)).toBe(expected)
  })
})

describe('chemistryOfSize', () => {
  it.each([
    ['CR2032', 'lithium_primary'],
    ['CR123A', 'lithium_primary'],
    ['CR2', 'lithium_primary'],
    ['LR44', 'alkaline'],
    ['SR44', 'silver_oxide'],
    ['23A', 'alkaline'],
    ['AA', 'unknown'],
    ['9V', 'unknown'],
    ['other', 'unknown'],
  ] as const)('%s -> %s', (size, expected) => {
    expect(chemistryOfSize(size)).toBe(expected)
  })
})

describe('findCapacityMah', () => {
  it.each([
    ['Power Plus Rechargeable AAA Batteries (4-Pack), 800 mAh Triple A Batteries', 800],
    ['2.4V NIMH 2300mAh Remote Control Battery', 2300],
    ['2779.0', 2779],
    ['0.0', null],
    ['Rechargeable AA Batteries (4-Pack)', null],
    ['', null],
  ] as const)('%j -> %j', (text, expected) => {
    expect(findCapacityMah(text)).toBe(expected)
  })
})
