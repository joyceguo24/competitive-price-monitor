import type { ProfileDefinition } from '@/core/profiles/types'
import { brandHasLines } from './brands'
import { isLightBulbPage } from './fleetfarm-page'
import { LIGHT_BULB_GROUPS, LIGHT_BULB_LABELS, groupOfLightBulb } from './labels'
import { normalizeLightBulb } from './normalize'

/**
 * Household light bulbs: compared by shape and base, brightness (the
 * incandescent watt equivalent) and light colour, per bulb. One brand's line
 * with all three and the pack count equal is one item (GE Relax HD BR30 65 W
 * soft white 2-pack).
 */
export const lightBulbsProfile: ProfileDefinition = {
  id: 'light_bulbs',
  version: 1,
  isFleetFarmPage: isLightBulbPage,
  normalize: normalizeLightBulb,
  labels: LIGHT_BULB_LABELS,
  brandHasLines,
  groups: LIGHT_BULB_GROUPS,
  groupOf: groupOfLightBulb,
  lineIdentifiesItem: true,
}
