import { catalogPageOf } from '@/core/sources/fleetfarm-catalog'
import { describe, expect, it } from 'vitest'
import { powerToolsProfile } from './index'

describe('powerToolsProfile', () => {
  it('is the power tools profile, version 1, whose line does not name an item', () => {
    expect(powerToolsProfile).toMatchObject({ id: 'power_tools', version: 1, lineIdentifiesItem: false })
    expect(powerToolsProfile.labels.name).toBe('Power tools')
    expect(powerToolsProfile.groups.length).toBeGreaterThan(0)
  })

  it('reads a product end to end: page, record, group and words', () => {
    const page = catalogPageOf('https://www.fleetfarm.com/detail/milwaukee-m18-fuel-1-2-in-hammer-drill-driver-kit/0000000000001', 'www.fleetfarm.com')
    expect(page !== null && powerToolsProfile.isFleetFarmPage(page)).toBe(true)
    const result = powerToolsProfile.normalize({ title: 'Milwaukee M18 FUEL 1/2 in. Hammer Drill/Driver Kit', brandRaw: 'Milwaukee', modelRaw: '2904-22', specifications: null, packQuantity: null })
    expect(result.attributesComplete).toBe(true)
    expect(powerToolsProfile.groupOf(result.attributes)).toBe('drills_drivers')
    expect(powerToolsProfile.labels.value('chemistry', result.attributes.chemistry.value)).toBe('18–20 V')
    expect(powerToolsProfile.brandHasLines?.('milwaukee')).toBe(true)
    expect(powerToolsProfile.brandHasLines?.('makita')).toBe(false)
  })
})
