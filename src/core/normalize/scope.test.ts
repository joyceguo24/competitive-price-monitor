import { describe, expect, it } from 'vitest'
import { decideScope, namesOnlyOtherVoltages } from './scope'
import { findSizes } from './size'
import type { Size } from './types'

/** The size the normalizer would hand to the scope check for a title alone. */
const sizeOf = (title: string): Size => {
  const found = findSizes(title)
  if (found.sizes.length > 1) return 'multiple'
  const [only] = found.sizes
  if (only !== undefined) return only
  return found.hasOther || namesOnlyOtherVoltages(title) ? 'other' : 'unknown'
}
const scopeOf = (title: string) => decideScope({ title, size: sizeOf(title) })

describe('decideScope', () => {
  it.each([
    'MAX AA Batteries (36-Pack), Double A Alkaline Batteries',
    'Kidde 9-Volt Smoke Detector Replacement Batteries',
    'AA Smoke Detectors Batteries, Consumer Electronics, Manufacture Approved, 2-Year Warranty, 4-Batteries Total',
    'CR2032 3-Volt Lithium Coin Battery with Child Safety Features for Apple AirTag and Key Fobs (4-Pack)',
    'CR2450 3-Volt Lithium Coin Battery for Key Fob, Car Remote, and Watch (2-Pack)',
    'CR123 3-Volt High Power Lithium Battery for Flashlights, Security Devices, and Home Safety and Automation (6-Pack)',
    'Coppertop Specialty A23 Batteries for Key Fobs, Car Alarms, and GPS Trackers (2-Pack)',
    'Zithion-X AA USB-C Rechargeable Lithium-Ion Batteries (4-Pack)',
    'AA USB Rechargeable Lithium Batteries (4-Pack)',
    'Power Plus Rechargeable AA Batteries (4-Pack), Double A Rechargeable Batteries',
    'eneloop Ni-MH AAA Rechargeable Batteries (12-Pack)',
    'Ultimate AAA Lithium Batteries Consumer Electronics Flashlight 8-Pack, Household Use',
    'AAA Super Alkaline Battery, 10-Years Shelf Life with Recloseable Packaging (300-Packs)',
    '60 of AA Alkaline Batteries With Reclosable Box',
    'Master Cell Long-Lasting C-Cell Alkaline Manganese Battery (2-Pack)',
    '303/357/76 1.5-Volt Silver Oxide Button Battery for Watches, Devices, and Calculators (12-Pack)',
    'A23 Batteries (2-Pack), 12V Miniature Alkaline Specialty Batteries',
    // Words that also describe a consumer cell or where it is used.
    'EBL AA Rechargeable Batteries, Pre-Charged, Hold Charge up to 5 Years, 16 Pack',
    'Energizer Recharge Universal AA, Holds Charge for 12 Months',
    'C Batteries for marine flashlights 4 Pack',
    'AA Lithium Batteries 8 Pack, Ideal for Marine Equipment',
    'Solar Lights Batteries AA NiMH 1.2V 12 Pack for Garden Lawn Lights',
    'Energizer MAX AA Batteries, Holder not included',
    'AA Rechargeable Batteries 8 Pack, charger not included',
    'Duracell Coppertop AA Batteries with On-Battery Tester 8 Pack',
    'AA Alkaline Batteries 48 Pack with Storage Case',
    'Lithium AA Batteries with Built-in USB-C Port (4-Pack)',
    'D Batteries 12 Pack Alkaline for Vacuum Cleaner and Toys',
    'Rayovac AA Batteries for Scooter Lights (8-Pack)',
    'AAA Replacement Batteries for Walkie Talkie, NiMH 4 Pack',
    'USB C Rechargeable AA Lithium Batteries 4 Pack',
    // Nothing positive says what this is, so it stays in scope and shows up as incomplete.
    '3-Volt 68 mAh Lithium Coin 5 Tear Strip',
    'Mystery Product',
  ])('keeps %j in scope', (title) => {
    expect(scopeOf(title)).toBeNull()
  })

  it.each([
    ['Recharge Value Charger for NiMH Rechargeable AA and AAA Batteries', 'charger'],
    ['Smart Charger for 8.4V - 1600mAh NiMH AIRSOFT Battery', 'charger'],
    ['6V/12V Combo Lead Acid Battery Charger', 'charger'],
    ['Marine Battery Charger 3-Bank 10A 12V Onboard Boat Charger IP68 Waterproof Smart On-Board Battery Charger', 'charger'],
    ['24-Volt 2A 3-Stage AGM Charger w/5.9 ft. Cordset', 'charger'],
    ['Charging Station for Quick Release Battery Pack', 'charger'],
    ['Hypercharge Fast Wireless Charging Pad', 'charger'],
    ['5 Volt 3000mAh Rechargeable Power Bank Kit', 'charger'],
    ['Fast Charger, 288-Watt Power Supply with Anderson Powerpole', 'charger'],
    ['Invisa-Qi Pro 10-Watt Kit', 'charger'],
    ['24V 3Amp Automatic Charger/Maintainer', 'charger'],
    ['REDLITHIUM USB Charger and Portable Power Source Kit', 'charger'],
    ['eneloop Advanced Individual Battery 3-Hour Quick Charger with 4 AAA eneloop Rechargeable Batteries Included', 'bundle'],
    ['Rechargeable Ion Speed 1000 NiMh Battery Charger with AA Batteries Included (8-Pack)', 'bundle'],
    ['eneloop pro Power Pack Includes 8AA, 2AAA Ni-MH Rechargeable Batteries, Advanced Charger and Plastic Storage Case', 'bundle'],
    ['8.4V NiMH 1600mAh Replaces DE AK47 Krinkov CQB Automatic Rifle + Charger', 'bundle'],
    ['8.4V NiMH 1600mAh Replaces DBoy Kalash AK-74M Airsoft AEG plus Charger', 'bundle'],
    ['9.6-Volt 1600mAh NiMH Butterfly Airsoft Battery for GC16-DST Plus Smart Charge', 'device_pack'],
    ['LED Flashlight with AA Batteries Included', 'bundle'],
    ['Automotives Battery Hydrometer Tester', 'accessory'],
    ['BATTERY AND RADIATOR FILLER JUG TYPE', 'accessory'],
    ['Wire Harness Replacement for RBC12 APC SU5000RMXLT5U', 'accessory'],
    ['AA Battery Holder with Leads', 'accessory'],
    ['Battery Tester for AA AAA C D 9V Batteries', 'accessory'],
    ['Battery Storage Case Organizer, Holds 93 Batteries', 'accessory'],
    ['12V 100Ah Marine Battery', 'vehicle_battery'],
    ['Lawn Mower Battery 12-Volt', 'vehicle_battery'],
    ['Vacuum Replacement Battery 21.6V', 'device_pack'],
    ['100-Watt 12-Volt, High Efficiency Monocrystalline Flexible Lightweight Solar Panel for RV, Marine', 'device'],
    ['REDLITHIUM Lithium-Ion Rechargeable USB 3.0 AH Battery', 'power_tool_pack'],
    ['M18 REDLITHIUM XC 5.0 Ah Battery', 'power_tool_pack'],
    ['12-Volt 10 Ah F2 Terminal Sealed Lead Acid (SLA) AGM Rechargeable Battery', 'vehicle_battery'],
    ['6-Volt 380 Ah AGM Rechargeable Battery w/Auto Post & Stud L16 Terminals', 'vehicle_battery'],
    ['12V Deep Cycle Marine Battery', 'vehicle_battery'],
    ['3.6-Volt NICAD 800 mAh Emergency Lighting Battery 026-150', 'device_pack'],
    ['8.4V NIMH 2300mAh Custom Packs Battery AA-EZBATT', 'device_pack'],
    ['3-Volt Alkaline 2500 mAh Door Lock Battery T83323', 'device_pack'],
    ['12V NIMH 400mAh Security System Battery NPB-BATTERY/U', 'device_pack'],
    ['14.4v Battery for Roomba Discovery 400 410 418 4000 APS 4905 - 2 Pack', 'device_pack'],
    ['Battery for Motorola PRO1150, SP10, SP21 (3-Pack)', 'device_pack'],
    ['HNN9044 Replacement for Motorola HNN9044A, HNN9044AR - 3 Pack', 'device_pack'],
    ['7.5V 600mAh Replaces Motorola Spirit PRO SV21, SV12, SV22 - 2 Pack', 'device_pack'],
    ['Replacement Battery with CLIP for Motorola XTS3000', 'device_pack'],
    ['CLS Replacement Lithium-Ion Battery', 'device_pack'],
    ['RM Series 2100 mAh Lithium-Ion Battery', 'device_pack'],
    ['ProTalk 2-Way Radio Built-In Lithium Ion Battery for Consumer Electronics', 'device_pack'],
    ['ZX1000 ZITHION-X Micro-USB Rechargeable Battery for the XP11R Flashlight', 'device_pack'],
    ['Lithium Polymer Rechargeable Battery Pack for FL60R, FL75R and FL85R LED Headlamps', 'device_pack'],
    ['7-Volt 2600mAh Battery for Gloves and Base Layers', 'device_pack'],
    ["9.6v 1600mAh NiMH Butterfly Airsoft Battery for AK / AEG'S", 'device_pack'],
    ['2/3 AAA Ni-CD Replacement Solar Rechargeable Batteries for Solar Powered Garden Lights, Set of 4', 'device_pack'],
    ['Coppertop C and D Alkaline Batteries for Household Devices (8-Pack)', 'multi_size'],
    ['Battery Multipack (AAA 24ct, AA 24ct, and CR2032 4ct)', 'multi_size'],
    ['MAX 6-Volt Battery (1-Pack), 6V Alkaline Battery', 'size_outside_vocabulary'],
    ['7-Volt 3400mAh Rechargeable Battery', 'size_outside_vocabulary'],
    ['CR2477 Lithium Coin Battery (1-Pack)', 'size_outside_vocabulary'],
  ] as const)('%j -> %s', (title, reason) => {
    expect(scopeOf(title)).toBe(reason)
  })
})

describe('namesOnlyOtherVoltages', () => {
  it.each([
    ['MAX 6-Volt Battery (1-Pack), 6V Alkaline Battery', true],
    ['8. 4V 1600mAh NiMH Butterfly', true],
    ['7.5V 600mAh Battery', true],
    ['Coppertop 9-Volt Alkaline Batteries', false],
    ['Ultimate Lithium AA Batteries (4-Pack), 1.5V Lithium Double A Batteries', false],
    ['A23 Batteries (2-Pack), 12V Miniature Alkaline Specialty Batteries', false],
    ['3-Volt 68 mAh Lithium Coin', false],
    ['1.2-Volt NIMH 1500 mAh', false],
    ['AA Alkaline Battery (60-Pack)', false],
  ] as const)('%j -> %s', (title, expected) => {
    expect(namesOnlyOtherVoltages(title)).toBe(expected)
  })
})
