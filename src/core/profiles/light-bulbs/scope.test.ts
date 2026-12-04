import { describe, expect, it } from 'vitest'
import { decideScope, namesAssortment } from './scope'

const scopeOf = (title: string, size = 'unknown', isMultiSize = false) => decideScope({ title, size, isMultiSize })

describe('decideScope', () => {
  it.each([
    '60-Watt Equivalent A19 Non-Dimmable LED Light Bulb Soft White (4-Pack)',
    'GE 65W Equivalent BR30 Relax LED HD Soft White Dimmable Indoor Bulb 2 Pk',
    'GE 40W A15 Appliance Bulb 2 Pk',
    'GE 4.5W LED Daylight Refrigerator Freezer Light Bulb',
    'GE 3W LED A15 Red Clear Party Light Bulb 1 Pk',
    'GE 9W LED A19 Outdoor Yellow Bug Light Bulb 1 Pk',
    'GE 60W A21 Soft White LED Battery Backup Smart Light Bulb',
    'GE 13W LED A21 Dusk to Dawn Soft White Outdoor Light Bulb 1 Pk',
    'GE Motion Sensing PAR38 Warm White Outdoor Floodlight',
    'GE 20-135-155W A21 Incandescent Security 2200K 3-Way Light Bulb 1 Pk',
    'Smart A19 LED Light Bulb, Works with Alexa and Dimmer Switches (2-Pack)',
    'A19 LED Light Bulb, Dimmer Compatible',
    'LED Light Bulb for Ceiling Fixtures and Table Lamps',
    'Westinghouse 13 Watt Mini Twist CFL Bulbs 4 Pk',
    'GE 40W T8 Microwave Oven Incandescent Bulb',
    'Genie Universal Garage Door Opener LED Bulb',
  ])('keeps %s', (title) => {
    expect(scopeOf(title)).toBeNull()
  })

  it.each([
    ['Sylvania SilverStar Halogen Headlight Bulb 9006STBP', 'vehicle_bulb'],
    ['Sylvania Long Life Mini Bulb 1156LLBP2', 'vehicle_bulb'],
    ['Basic Incandescent Miniature Bulbs 1157 - 10 Pk', 'vehicle_bulb'],
    ['Sylvania 9006 White LED Bulb 2 Pk', 'vehicle_bulb'],
    ['Sylvania H11 White LED Bulb 2 Pk', 'vehicle_bulb'],
    ['Sylvania Basic Halogen Fog Light Bulb 880BP', 'vehicle_bulb'],
    ['Peterson Amber 2-Bulb Side Marker Light', 'vehicle_bulb'],
    ['Hillman Screw Base Bulb for 6V Lantern 4.9V x 0.30 Amp', 'flashlight_bulb'],
    ['Krypton Flashlight Bulb PR2', 'flashlight_bulb'],
    ['GE 0.5W LED C7 Night Light Replacement Clear Bulbs 2 Pk', 'night_light'],
    ['GE 7.5W White Night Light Bulb', 'night_light'],
    ['Sylvania Clear C7 Replacement Bulbs', 'string_lights'],
    ['Workmax 24 ft. 12-Pc LED Bulb Outdoor String Lights', 'string_lights'],
    ['Sylvania 100 Ct LED 8-Function Color Changing C6 Bulb Lights', 'string_lights'],
    ['GE C by GE 80 in. Plug-In Smart Strip Under Cabinet LED Lights', 'led_strip'],
    ['GE C by GE C-Start Wi-Fi Smart Switch Dimmer for All Bulbs', 'accessory'],
    ['Westinghouse Wi-Fi Smart Plug Indoor Wi-Fi Control', 'accessory'],
    ['E26 to E12 Light Bulb Socket Adapter', 'accessory'],
    ['Leviton Pull Chain LED Lampholder w/ 10W LED Lamp Guard', 'accessory'],
    ['GE 120W Equivalent PAR38 LED Warm White Dimmable Outdoor Nighthawk Light Fixture', 'fixture'],
    ['Exhart Edison Bulb Solar Lantern', 'fixture'],
    ['All-Pro 100 Watt Vapor Tight Incandescent Floodlight', 'fixture'],
    ['Halo Bronze LED Twin Head Floodlight', 'fixture'],
    ['GE 2-Pk 32W T8 Utility Cool White Fluorescent Light Bulb', 'linear_tube'],
    ['GE 32W T8 Kitchen & Bath Bulb 2 Pk', 'linear_tube'],
    ['GE Universal T8/T12 48 in. LED Daylight Slim Tube 1 Ct', 'linear_tube'],
    ['GE 22W T9 K/B 8 in. Circline Fluorescent Bulb', 'linear_tube'],
    ['GE 13W T4 Soft White Plug-In Biax Light Bulb', 'linear_tube'],
    ['GE 125W R40 Clear Incandescent Heat Lamp Light Bulb', 'heat_lamp'],
    ['Little Giant 250W Red Replacement Bulb for Brooder Lamp', 'heat_lamp'],
    ['Satco 250W Red Infrared Incandescent Heat Lamp', 'heat_lamp'],
    ['GE 9W LED A19 Grow Light 1 Ct', 'grow_light'],
    ['GE 50W R20 Indoor Plant Floodlight', 'grow_light'],
    ['GE 175W Multi-Vapor HID Metal Halide Light Bulb', 'utility_lamp'],
    ['GE Lucalox HID High Pressure Sodium Bulb', 'utility_lamp'],
    ['GT-Lite 10,000 Lumen Adjustable 3-Panel LED Garage Bulb', 'utility_lamp'],
    ['Satco Natural Light HID Mogul Base Replacement LED Bulb', 'utility_lamp'],
    ['LED Corn Light Bulb 5000K', 'utility_lamp'],
  ])('sets aside %s as %s', (title, reason) => {
    expect(scopeOf(title)).toBe(reason)
  })

  it('sets aside a pack of several kinds', () => {
    expect(scopeOf('A19 LED Light Bulb Variety Pack', 'a19_e26', true)).toBe('mixed_pack')
  })

  it('sets aside a shape or base outside the vocabulary', () => {
    expect(scopeOf('GE Edison 40W G9 Halogen Low Voltage Light Bulb', 'other')).toBe('shape_outside_vocabulary')
  })

  it('does not read a lumen output or a colour temperature as a vehicle bulb number', () => {
    expect(scopeOf('A19 LED 880 Lumens 2700K', 'a19_e26')).toBeNull()
    expect(scopeOf('A19 LED 1600 lm 3000 K', 'a19_e26')).toBeNull()
  })
})

describe('namesAssortment', () => {
  it.each(['A19 LED Light Bulb Variety Pack', 'Sylvania G40 Soft Glow Replacement Bulbs 2 Pk Assorted', 'Assortment of Bulbs'])('hears an assortment in %s', (title) => {
    expect(namesAssortment(title)).toBe(true)
  })

  it('hears none in a plain title', () => {
    expect(namesAssortment('GE 60W LED Soft White Light Bulb 4 Pk')).toBe(false)
  })
})
