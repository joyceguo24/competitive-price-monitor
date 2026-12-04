import { describe, expect, it } from 'vitest'
import { extrasStartOf, headOf, kindTextOf, wordsOf } from './words'

describe('wordsOf', () => {
  it.each([
    ['M18 FUEL 1/2 in. Hammer Drill/Driver (Tool-Only)', 'm18 fuel 1 2 in hammer drill driver tool only'],
    ['20V MAX* XR® 5.0Ah Battery Pack', '20v max xr 5.0ah battery pack'],
    ['M18 FUEL 1/2 in. HTIW + M12 Ratchet Kit', 'm18 fuel 1 2 in htiw plus m12 ratchet kit'],
    ['Drill & Impact Driver Combo Kit', 'drill and impact driver combo kit'],
    ['milwaukee-m18-fuel-1-2-in-hammer-drill-driver-kit', 'milwaukee m18 fuel 1 2 in hammer drill driver kit'],
    ['DEWALT 20V MAX 2.0A H Li-Ion Battery - 2 Pk.', 'dewalt 20v max 2.0a h li ion battery 2 pk'],
  ])('reads %j as %j', (title, words) => {
    expect(wordsOf(title)).toBe(words)
  })
})

describe('headOf', () => {
  it.each([
    ['hammer drill driver kit w 2 batteries charger and bag', 'hammer drill driver kit'],
    ['circular saw with blade', 'circular saw'],
    ['battery pack plus charger', 'battery pack'],
    ['drill driver kit case included', 'drill driver kit'],
    ['impact driver bit set', 'impact driver bit set'],
  ])('keeps the product of %j: %j', (words, head) => {
    expect(headOf(words)).toBe(head)
  })
})

describe('extrasStartOf', () => {
  it('finds where the extras start', () => {
    expect(extrasStartOf('drill driver kit w batteries')).toBe(16)
    expect(extrasStartOf('drill driver kit')).toBe(-1)
  })
})

describe('kindTextOf', () => {
  it('leaves out what follows "for": the tool a part fits is not the product', () => {
    expect(kindTextOf('replacement battery for m18 fuel impact wrench')).toBe('replacement battery')
    expect(kindTextOf('m18 fuel impact wrench')).toBe('m18 fuel impact wrench')
  })
})
