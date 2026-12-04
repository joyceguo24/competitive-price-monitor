import type { ProfileDefinition } from '../types'
import { toolBrandHasLines } from './brands'
import { isPowerToolPage } from './fleetfarm-pages'
import { POWER_TOOL_GROUPS, POWER_TOOL_LABELS, powerToolGroupOf } from './labels'
import { normalizePowerTool } from './normalize'

/**
 * Cordless (and corded) power tools, their battery packs and chargers,
 * chiefly DeWalt and Milwaukee. The three keys are the kind of tool, its
 * voltage class and what comes in the box. One product line holds many
 * tools, so only a barcode or the model number makes a same-item pair; the
 * attributes make at most a comparable.
 */
export const powerToolsProfile: ProfileDefinition = {
  id: 'power_tools',
  version: 1,
  isFleetFarmPage: isPowerToolPage,
  normalize: normalizePowerTool,
  labels: POWER_TOOL_LABELS,
  brandHasLines: toolBrandHasLines,
  groups: POWER_TOOL_GROUPS,
  groupOf: powerToolGroupOf,
  lineIdentifiesItem: false,
}
