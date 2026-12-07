import { lightBulbsProfile } from './light-bulbs'
import { powerToolsProfile } from './power-tools'
import { trashBagsProfile } from './trash-bags'
import { type CategoryProfileId, isProfileId, type ProfileDefinition, type ProfileId } from './types'

/**
 * The profiles beyond batteries, by id. Batteries are not here: their
 * normalizer, page filter and labels predate profiles and are used as they
 * are (`src/core/normalize`, `src/core/sources/fleetfarm-catalog.ts`).
 */
export const CATEGORY_PROFILES: Readonly<Record<CategoryProfileId, ProfileDefinition>> = Object.freeze({
  trash_bags: trashBagsProfile,
  light_bulbs: lightBulbsProfile,
  power_tools: powerToolsProfile,
})

export const categoryProfile = (id: CategoryProfileId): ProfileDefinition => CATEGORY_PROFILES[id]

/**
 * The profile a category names in `categories.matching_profile`. A value the
 * code does not know reads as batteries, the profile every category had
 * before there were others: a database written by an older version holds
 * nothing else.
 */
export const profileIdOf = (matchingProfile: string | null): ProfileId => (matchingProfile !== null && isProfileId(matchingProfile) ? matchingProfile : 'batteries')
