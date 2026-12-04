import { describe, expect, it } from 'vitest'
import { readKind } from './tool-kind'
import { wordsOf } from './words'

const kindOf = (title: string) => readKind(wordsOf(title)).kind

describe('readKind, Home Depot titles', () => {
  it.each([
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless 1/2 in. Hammer Drill/Driver (Tool-Only)', 'hammer_drill'],
    ['20V MAX XR Cordless Brushless 1/2 in. Drill/Driver (Tool Only)', 'drill_driver'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless 1/4 in. Hex Impact Driver (Tool-Only)', 'impact_driver'],
    ['M18 FUEL SURGE 18V Lithium-Ion Brushless Cordless 1/4 in. Hex Hydraulic Driver (Tool-Only)', 'impact_driver'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless 1/2 in. High Torque Impact Wrench with Friction Ring (Tool-Only)', 'impact_wrench'],
    ['M12 FUEL 12V Lithium-Ion Brushless Cordless 3/8 in. Ratchet (Tool-Only)', 'ratchet'],
    ['M12 12V Lithium-Ion Cordless Right Angle Drill/Driver (Tool-Only)', 'right_angle_drill'],
    ['M12 12V Lithium-Ion Cordless 1/4 in. Hex 2-Speed Screwdriver Kit', 'screwdriver'],
    ['20V MAX XR Lithium-Ion Cordless Brushless Drywall Screw Gun (Tool Only)', 'screwdriver'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless 1-1/8 in. SDS-Plus Rotary Hammer (Tool-Only)', 'rotary_hammer'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless 7-1/4 in. Circular Saw (Tool-Only)', 'circular_saw'],
    ['FLEXVOLT 60V MAX Cordless Brushless 7-1/4 in. Worm Drive Style Circular Saw (Tool Only)', 'circular_saw'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless SAWZALL Reciprocating Saw (Tool-Only)', 'reciprocating_saw'],
    ['M12 FUEL 12V Lithium-Ion Brushless Cordless HACKZALL Reciprocating Saw (Tool-Only)', 'reciprocating_saw'],
    ['20V MAX XR Cordless Brushless Jigsaw (Tool Only)', 'jigsaw'],
    ['20V MAX 7-1/4 in. Cordless Sliding Miter Saw (Tool Only)', 'miter_saw'],
    ['FLEXVOLT 60V MAX Cordless Brushless 8-1/4 in. Table Saw (Tool Only)', 'table_saw'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless Deep Cut Band Saw (Tool-Only)', 'band_saw'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless Oscillating Multi-Tool (Tool-Only)', 'oscillating_tool'],
    ['M12 FUEL 12V Lithium-Ion Brushless Cordless 3 in. Cut Off Tool (Tool-Only)', 'cut_off_tool'],
    ['20V MAX XR Cordless Brushless 4-1/2 in. to 5 in. Paddle Switch Small Angle Grinder (Tool Only)', 'angle_grinder'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless 4-1/2 in./5 in. Braking Cut-Off/Grinder (Tool-Only)', 'angle_grinder'],
    ['M12 FUEL 12V Lithium-Ion Brushless Cordless 1/4 in. Right Angle Die Grinder (Tool-Only)', 'die_grinder'],
    ['M12 FUEL 12V Lithium-Ion Brushless Cordless Variable Speed Polisher/Sander (Tool-Only)', 'polisher'],
    ['20V MAX XR Cordless Brushless 5 in. Random Orbital Sander (Tool Only)', 'sander'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless 18-Gauge Brad Nailer (Tool-Only)', 'brad_nailer'],
    ['20V MAX XR Lithium-Ion Cordless 16-Gauge Angled Finish Nailer (Tool Only)', 'finish_nailer'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless 21-Degree Framing Nailer (Tool-Only)', 'framing_nailer'],
    ['M12 12V Lithium-Ion Cordless 23-Gauge Pin Nailer (Tool-Only)', 'pin_nailer'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless Coil Roofing Nailer (Tool-Only)', 'roofing_nailer'],
    ['20V MAX XR Lithium-Ion Cordless 18-Gauge Narrow Crown Stapler (Tool Only)', 'stapler'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless Compact Router (Tool-Only)', 'router'],
    ['M18 18V Lithium-Ion Cordless ROVER LED Flood Light (Tool-Only)', 'light'],
    ['M18 ROCKET Dual Power Tower Light', 'area_light'],
    ['M18 FUEL 18V Lithium-Ion Brushless Cordless 9 Gal. Dual Battery Wet/Dry Vacuum (Tool-Only)', 'vacuum'],
    ['M12 12V Lithium-Ion Cordless Compact Inflator (Tool-Only)', 'inflator'],
    ['M18 18V Lithium-Ion Cordless 2-Speed Grease Gun Kit with One 3.0 Ah Battery', 'grease_gun'],
    ['20V MAX Cordless Heat Gun (Tool Only)', 'heat_gun'],
    ['15 Amp Corded 7-1/4 in. Circular Saw', 'circular_saw'],
  ] as const)('%j -> %s', (title, kind) => {
    expect(kindOf(title)).toBe(kind)
  })
})

describe('readKind, combo kits', () => {
  it.each([
    'M18 FUEL 18V Lithium-Ion Brushless Cordless Hammer Drill and Impact Driver Combo Kit (2-Tool) with 2 Batteries',
    '20V MAX Cordless Drill/Driver and Impact Driver, 2 Tool Combo Kit with (2) 20V 1.3Ah Batteries and Charger',
    'Milwaukee M18 FUEL 1/2 in. HTIW w/ Friction Ring & Grease Gun Combo Kit',
    'Milwaukee M12 Cordless 3/8 in. Impact Wrench Kit w/ M12 Inflator',
    'DEWALT FLEXVOLT Cordless Hammerdrill & Impact Driver Kit',
    'Milwaukee M18 Brushless 1/2 in. HTIW + M12 3/8 in. Ratchet Kit',
    'Milwaukee M18 FUEL 3-Piece Combo Kit',
    'DEWALT 20V MAX Brushless Cordless Drill/Driver, Impact Driver & Multi-Tool 3-Tool Combo Kit',
  ])('reads %j as a combo kit', (title) => {
    expect(kindOf(title)).toBe('combo_kit')
  })

  it('counts the tools a combo kit names', () => {
    expect(readKind(wordsOf('M18 FUEL 7-Tool Combo Kit')).toolCount).toBe(7)
    expect(readKind(wordsOf('M18 Cordless Four Tool Combo Kit')).toolCount).toBe(4)
    expect(readKind(wordsOf('M18 FUEL Hammer Drill and Impact Driver Combo Kit (2-Tool)')).toolCount).toBe(2)
    expect(readKind(wordsOf('DEWALT 20V MAX 2-Tool Kit')).kind).toBe('combo_kit')
    expect(readKind(wordsOf('M18 FUEL Hammer Drill/Driver Kit')).toolCount).toBeNull()
  })

  it('does not read a number before "tool" as a tool count without a kit', () => {
    expect(readKind(wordsOf('M18 FUEL Gen 4 Tool')).kind).toBeNull()
    expect(readKind(wordsOf('M18 FUEL Gen 4 Tool')).toolCount).toBeNull()
  })

  it('reads a combo kit sold with batteries as a combo kit, and a combination wrench as no kit', () => {
    expect(kindOf('DEWALT 20V MAX Cordless 5-Tool Combo Kit w/ Batteries & Contractor Bag')).toBe('combo_kit')
    expect(kindOf('Milwaukee M18 FUEL 2-Tool Combo Kit w/ HIGH OUTPUT Batteries')).toBe('combo_kit')
    expect(kindOf('Milwaukee 1/2 in. SAE Ratcheting Combo Wrench')).toBeNull()
  })

  it('does not read one tool, or a light or dust extractor sold with it, as several', () => {
    expect(kindOf('DEWALT 20V MAX Cordless Tripod Light, Light Only Bare Tool')).toBe('area_light')
    expect(kindOf('M18 FUEL 1/2 in. Hammer Drill/Driver Kit with Drill Bit Set')).toBe('hammer_drill')
    expect(kindOf('20V MAX Drill/Driver Kit with LED Light')).toBe('drill_driver')
    expect(kindOf('M18 FUEL 1-1/8 in. SDS Plus Rotary Hammer Kit w/ Dust Extractor')).toBe('rotary_hammer')
    expect(kindOf('DEWALT ATOMIC 20V MAX Multi-Head Drill/Driver')).toBe('drill_driver')
  })
})

describe('readKind, batteries and chargers', () => {
  it.each([
    ['M18 18V Lithium-Ion XC Extended Capacity 5.0Ah Battery Pack (2-Pack)', 'battery'],
    ['20V MAX XR Premium Lithium-Ion 5.0Ah Battery Pack', 'battery'],
    ['Milwaukee 2 Pack M12 REDLITHIUM CP2.0 Batteries', 'battery'],
    ['DEWALT 20V MAX XR 4Ah Dual Pack Battey', 'battery'],
    ['M18 REDLITHIUM HIGH OUTPUT XC8.0 Pack', 'battery'],
    ['M18 and M12 12-Volt/18-Volt Lithium-Ion Multi-Voltage Battery Charger', 'charger'],
    ['DEWALT 12V MAX-20V MAX-FLEXVOLT 6 Amp Fast Charger', 'charger'],
    ['Milwaukee M18 Six Pack Sequential Charger', 'charger'],
    ['DEWALT 20V MAX Lithium Ion Battery Charger', 'charger'],
    ['M18 18V Lithium-Ion XC Starter Kit with 5.0Ah Battery and Charger', 'battery_starter_kit'],
    ['Milwaukee M18 REDLITHIUM HIGH OUTPUT HD12.0 Battery Pack w/ Rapid Charger', 'battery_starter_kit'],
    ['DEWALT 20V MAX 5.0 Ah Battery Charger with Bag', 'battery_starter_kit'],
    ['DEWALT 20V MAX 5Ah Battery and Charger Kit', 'battery_starter_kit'],
    ['Milwaukee M12 2.0 Ah Battery Charger Starter Kit', 'battery_starter_kit'],
    ['Replacement Battery for M18 FUEL Impact Wrench', 'battery'],
  ] as const)('%j -> %s', (title, kind) => {
    expect(kindOf(title)).toBe(kind)
  })
})

describe('readKind, tools outside the vocabulary and nothing at all', () => {
  it.each([
    'M18 FUEL 18V Lithium-Ion Brushless Cordless 6-1/2 in. Plunge Track Saw (Tool-Only)',
    'M18 FUEL 5 CFM Vacuum Pump Kit',
    'M12 M-SPECTOR 360 Inspection Camera Kit',
    'Milwaukee M12 M-SPECTOR 360 Kit',
    'M18 18V Lithium-Ion Cordless Transfer Pump (Tool-Only)',
    'DEWALT 20V MAX 18 Ga. Swivel Head Offset Shears Bare Tool',
    'DEWALT 20V MAX Brushless Cordless Paper Tape Nailer Bare Tool',
    'DEWALT 6 in. Bench Grinder',
  ])('reads %j as another tool', (title) => {
    expect(kindOf(title)).toBe('other')
  })

  it('reads nothing from a title that names no tool, battery or charger', () => {
    expect(kindOf('Milwaukee M18 FUEL Striker Hammer Chisel Bare Tool')).toBeNull()
    expect(kindOf('16 oz. Rip Claw Steel Hammer')).toBeNull()
  })
})

describe('readKind, what a product is when nothing says it is powered', () => {
  it.each([
    ['Milwaukee 1/2 in. Drive 18 in. Flex Head Ratchet', 'hand_tool'],
    ['DEWALT 4 pc Screwdriver Set', 'hand_tool'],
    ['DEWALT Heavy-Duty Aluminum Stapler/Brad Nailer', 'hand_tool'],
    ['DEWALT Swivel Head Rivet Tool', 'hand_tool'],
    ['Milwaukee 325 Lumen LED Focusing Flashlight', 'not_a_tool'],
    ['DEWALT Heavy Duty Tire Inflator with Sight Glass', 'air_tool'],
    ['DEWALT 3/8 in. Drive Impact Wrench', 'air_tool'],
  ] as const)('%j: %s unpowered', (title, reason) => {
    expect(readKind(wordsOf(title)).unpowered).toBe(reason)
  })

  it('leaves a tool that is powered whatever its title says, or a tool beside one, as it is', () => {
    expect(readKind(wordsOf('DEWALT 7-1/4 in. Lightweight Circular Saw')).unpowered).toBeNull()
    expect(readKind(wordsOf('Milwaukee M12 FUEL 3/8 in. Ratchet Kit')).unpowered).toBe('hand_tool')
    expect(readKind(wordsOf('Ratchet and Circular Saw Combo Kit')).unpowered).toBeNull()
    expect(readKind(wordsOf('Mystery Product')).unpowered).toBeNull()
  })

  it('needs a battery platform for a light', () => {
    expect(readKind(wordsOf('M18 Stick Light')).needsPlatform).toBe(true)
    expect(readKind(wordsOf('M18 FUEL Hammer Drill/Driver')).needsPlatform).toBe(false)
  })
})
