import { describe, expect, it } from 'vitest'
import { decideScope, namesPlatform, namesPower } from './scope'
import { readKind } from './tool-kind'
import { wordsOf } from './words'

const scopeOf = (title: string, decoded = false) => {
  const words = wordsOf(title)
  return decideScope({ words, kind: readKind(words), isPowered: decoded || namesPower(words), isOnPlatform: decoded || namesPlatform(words) })
}

describe('decideScope, in scope', () => {
  it.each([
    'M18 FUEL 18V Lithium-Ion Brushless Cordless 1/2 in. Hammer Drill/Driver (Tool-Only)',
    'M18 FUEL 1/2 in. Hammer Drill/Driver Kit with (2) 5.0 Ah Batteries, Charger and Bag',
    'DEWALT 20V MAX Cordless 5-Tool Combo Kit w/ Batteries & Contractor Bag',
    'Drill/Driver Kit (Case Included)',
    'M18 FUEL 1-1/8 in. SDS Plus Rotary Hammer Kit w/ Dust Extractor',
    'Milwaukee M18 FUEL 1/2 in. HTIW w/ Friction Ring & Grease Gun Combo Kit',
    'M18 18V Lithium-Ion XC Extended Capacity 5.0Ah Battery Pack (2-Pack)',
    'M18 and M12 Multi-Voltage Battery Charger',
    'DEWALT ToughSystem 2.0 20V Dual Port Charger Box',
    'Milwaukee M18 PACKOUT 6-Bay Rapid Charger',
    'Milwaukee M18 FUEL PACKOUT Cordless 2.5 Gallon Wet/Dry Vacuum',
    'Milwaukee M18 FUEL 3-in-1 Backpack Vacuum',
    'Milwaukee M12 FUEL INSIDER Extended Reach Box Ratchet',
    'Milwaukee M12 Compact Charger and Portable Power Source',
    'Milwaukee M12 FUEL 3/8 in. Ratchet Kit',
    'M18 Stick Light',
    'Milwaukee M18 18V Cordless Transfer Pump (Tool-Only)',
    'DEWALT 20V MAX Corded/Cordless Air Inflator',
    'Milwaukee M18 FUEL Striker Hammer Chisel Bare Tool',
    'DEWALT 7-1/4 in. Lightweight Circular Saw',
    'Milwaukee M18 FUEL 14 in. Abrasive Chop Saw (Tool-Only)',
    'Milwaukee 14 in. Corded Abrasive Cut-Off Machine',
    'Mystery Product',
  ])('keeps %j', (title) => {
    expect(scopeOf(title)).toBeNull()
  })

  it('keeps a tool whose model number says it is powered', () => {
    expect(scopeOf('DEWALT 1/2 in. Impact Wrench w/ Detent Pin Anvil', true)).toBeNull()
    expect(scopeOf('DEWALT 1/2 in. Impact Wrench w/ Detent Pin Anvil')).toBe('air_tool')
    expect(scopeOf('DEWALT 20V MAX LED Work Light', false)).toBeNull()
  })
})

describe('decideScope, set aside', () => {
  it.each([
    ['DEWALT 7-1/4 in. 24T Circular Saw Blade', 'accessory'],
    ['SHOCKWAVE Impact Duty Driver Bit Set (40-Piece)', 'accessory'],
    ['Milwaukee M18 High Torque Impact Wrench Protective Boot', 'accessory'],
    ['DEWALT 18V to 20V Battery Adapter', 'accessory'],
    ['Assorted 80/120/180 Grit Mesh Sanding Sheets for M12 FUEL Orbital Detail Sander (12-Pack)', 'accessory'],
    ['Milwaukee M18 FUEL QUIK-LOK Edger Attachment', 'accessory'],
    ['DEWALT 1/2 in. Drive Impact Extension', 'accessory'],
    ['Milwaukee SHOCKWAVE Impact Duty Drill & Drive Set (40-Piece)', 'accessory'],
    ['Milwaukee 2 pc SHOCKWAVE Impact Duty 2 in. ECX Combo Kit', 'accessory'],
    ['Milwaukee 1/2 in. SAE Ratcheting Combo Wrench', 'hand_tool'],
    ['Milwaukee M12 Heated TOUGHSHELL Jacket Kit w/ Battery', 'apparel'],
    ['Milwaukee Impact Demolition Gloves', 'apparel'],
    ['Milwaukee M18 PACKOUT Jobsite Bluetooth Radio + Charger', 'audio'],
    ['DEWALT ToughSystem Bluetooth Music Charger', 'audio'],
    ['Milwaukee PACKOUT M18 Battery Rack', 'storage'],
    ['Milwaukee PACKOUT 22 in. Rolling Modular Tool Box', 'storage'],
    ['DEWALT 16 in. Pro Open Mouth Tool Bag', 'storage'],
    ['Milwaukee M18 FUEL 16 in. Chainsaw Kit', 'outdoor_power'],
    ['DEWALT 20V MAX 13 in. Cordless String Trimmer w/ Charger & 4.0Ah Battery', 'outdoor_power'],
    ['Milwaukee M18 Brushless Blower (Bare Tool)', 'outdoor_power'],
    ['Milwaukee M12 FUEL HATCHET 6 in. Pruning Saw', 'outdoor_power'],
    ['DEWALT 20V MAX 550 PSI Cordless Power Cleaner Bare Tool', 'outdoor_power'],
    ['DEWALT 3/8 in. Drive Pneumatic Ratchet', 'air_tool'],
    ['DEWALT 6 Gal. 165 PSI Electric Pancake Air Compressor', 'air_tool'],
    ['Milwaukee M18 FUEL 2 Gal. Compact Quiet Compressor (Tool-Only)', 'air_tool'],
    ['DEWALT 18 Ga. Precision Point Brad Nailer', 'air_tool'],
    ['DEWALT Heavy Duty Tire Inflator with Sight Glass and 10 in. Hose', 'air_tool'],
    ['Milwaukee M18 70,000 BTU Forced Air Propane Heater', 'not_a_tool'],
    ['Milwaukee M18 Cordless Jobsite Fan (Fan Only)', 'not_a_tool'],
    ['Milwaukee M18 TOP-OFF 175W Power Supply w/ M18 REDLITHIUM XC5.0 Battery Pack', 'not_a_tool'],
    ['DEWALT 12V/20V MAX USB Power Source', 'not_a_tool'],
    ['Milwaukee M18 HOTSHOT Jump Starter', 'not_a_tool'],
    ['Milwaukee 325 Lumen LED Focusing Flashlight', 'not_a_tool'],
    ['Milwaukee REDLITHIUM USB ROVER Pivoting Flood Light', 'not_a_tool'],
    ['Milwaukee Brewers Multi-Use Fan Decals - 6 Pk', 'not_a_tool'],
    ['DEWALT 1/3 HP Submersible Utility Pump', 'not_a_tool'],
    ['Milwaukee 400 Amp Clamp Meter', 'hand_tool'],
    ['Milwaukee 50-1000 VAC Non-Contact Voltage Detector w/ LED Work Light', 'hand_tool'],
    ['Milwaukee 150 ft. Laser Distance Meter', 'hand_tool'],
    ['DEWALT 25 ft. ATOMIC Compact Series Tape Measure', 'hand_tool'],
    ['DEWALT 16 oz. Rip Claw Steel Hammer', 'hand_tool'],
    ['Milwaukee 10 in. Adjustable Chrome-Plated Wrench', 'hand_tool'],
    ['Milwaukee HVAC Demo Driver', 'hand_tool'],
    ['Milwaukee 12 in. PVC/ABS Saw', 'hand_tool'],
    ['Milwaukee 1/2 in. Drive 18 in. Flex Head Ratchet', 'hand_tool'],
    ['DEWALT Swivel Head Rivet Tool', 'hand_tool'],
    ['DEWALT MT16 Multi-Tool', 'hand_tool'],
    ['DEWALT Heavy-Duty Aluminum Stapler/Brad Nailer', 'hand_tool'],
  ] as const)('%j -> %s', (title, reason) => {
    expect(scopeOf(title)).toBe(reason)
  })
})

describe('namesPower and namesPlatform', () => {
  it.each([
    ['m18 fuel hammer drill', true, true],
    ['20v max xr drill', true, true],
    ['15 amp corded circular saw', true, false],
    ['cordless screwdriver', true, false],
    ['rechargeable led flashlight', false, false],
    ['usb rechargeable 5v work light', false, false],
    ['1 2 in drive flex head ratchet', false, false],
  ] as const)('%j: powered %s, on a platform %s', (words, powered, onPlatform) => {
    expect(namesPower(words)).toBe(powered)
    expect(namesPlatform(words)).toBe(onPlatform)
  })
})
