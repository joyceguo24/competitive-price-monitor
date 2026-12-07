import { describe, expect, it } from 'vitest'
import { catalogPageOf } from '@/core/sources/fleetfarm-catalog'
import { trashBagsProfile } from './index'

describe('the trash bag profile', () => {
  it('is the trash_bags profile, version 1, where a line names one item', () => {
    expect(trashBagsProfile).toMatchObject({ id: 'trash_bags', version: 1, lineIdentifiesItem: true })
    expect(trashBagsProfile.labels.name).toBe('Trash bags')
    expect(trashBagsProfile.groups.map((group) => group.key)).toContain('kitchen')
  })

  it('wires the page filter, the normalizer and the groups together', () => {
    const page = catalogPageOf('https://www.fleetfarm.com/detail/glad-13-gal-tall-kitchen-drawstring-trash-bags-120-ct/0000000000001', 'www.fleetfarm.com')
    expect(page !== null && trashBagsProfile.isFleetFarmPage(page)).toBe(true)
    const result = trashBagsProfile.normalize({ title: 'Glad 13 Gal Tall Kitchen Drawstring Trash Bags - 120 Ct', brandRaw: 'Glad', modelRaw: null, specifications: null, packQuantity: null })
    expect(result.attributes.profile).toBe('trash_bags')
    expect(trashBagsProfile.groupOf(result.attributes)).toBe('kitchen')
  })
})
