import { describe, expect, it } from 'vitest'
import { catalogPageOf } from '@/core/sources/fleetfarm-catalog'
import { lightBulbsProfile } from './index'

describe('lightBulbsProfile', () => {
  it('is the light bulbs profile, version 1, where a line names one item', () => {
    expect(lightBulbsProfile).toMatchObject({ id: 'light_bulbs', version: 1, lineIdentifiesItem: true })
    expect(lightBulbsProfile.labels.name).toBe('Light bulbs')
    expect(lightBulbsProfile.groups.map((group) => group.key)).toEqual(['standard', 'reflector', 'decorative', 'other'])
  })

  it("counts a product without a line only for a brand whose lines the dictionary lists", () => {
    expect(lightBulbsProfile.brandHasLines?.('ge')).toBe(true)
    expect(lightBulbsProfile.brandHasLines?.('satco')).toBe(false)
    expect(lightBulbsProfile.brandHasLines?.(null)).toBe(false)
  })

  it('reads a product, groups it and recognises its Fleet Farm page', () => {
    const result = lightBulbsProfile.normalize({ title: 'GE 60W LED Soft White A19 Light Bulb 4 Pk', brandRaw: 'GE', modelRaw: null, specifications: null, packQuantity: null })
    expect(result.attributes.profile).toBe('light_bulbs')
    expect(lightBulbsProfile.groupOf(result.attributes)).toBe('standard')
    const page = catalogPageOf('https://www.fleetfarm.com/detail/ge-60w-led-soft-white-light-bulb-4-pk-/0000000000001', 'www.fleetfarm.com')
    expect(page !== null && lightBulbsProfile.isFleetFarmPage(page)).toBe(true)
  })
})
