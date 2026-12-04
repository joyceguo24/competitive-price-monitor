import type { ProfileDefinition } from '../types'
import { brandHasLines } from './brands'
import { groupOfBag, TRASH_BAG_GROUPS, trashBagLabels } from './labels'
import { normalizeTrashBag } from './normalize'
import { isTrashBagPage } from './page-filter'

/**
 * The trash bag profile: capacity, bag type and closure are the three keys
 * matching reads, and a bag is the unit a pack price is divided by. One
 * brand's line names one item (a Glad ForceFlex 13-gallon drawstring 40-count
 * is one product, whatever its scent), so the attributes alone can make a
 * same-item pair.
 *
 * Version 1, 4 December 2026: the first reader of trash bags.
 */
export const trashBagsProfile: ProfileDefinition = {
  id: 'trash_bags',
  version: 1,
  isFleetFarmPage: isTrashBagPage,
  normalize: normalizeTrashBag,
  labels: trashBagLabels,
  brandHasLines,
  groups: TRASH_BAG_GROUPS,
  groupOf: groupOfBag,
  lineIdentifiesItem: true,
}
