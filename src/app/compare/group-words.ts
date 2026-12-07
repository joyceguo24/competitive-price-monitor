import type { ProfileId } from '@/core/profiles/types'
import { labelsFor } from '../_profiles/labels'

/**
 * What the Compare page calls the groups of its overview. Batteries are
 * grouped by size and keep the words they always had; every other profile
 * names its groups (`groupWords` in `src/core/profiles/<profile>/labels.ts`:
 * bag types, bulb shapes, kinds of tool), and one that does not calls them groups.
 */

export type GroupWords = Readonly<{
  /** One group in a sentence: "by size". */
  noun: string
  /** The name over a column of groups, and beside the filter: "Size". */
  heading: string
  /** The filter's choice of every group: "All sizes". */
  all: string
  /** The filter's landmark: "Battery sizes". */
  landmark: string
}>

const BATTERY_WORDS: GroupWords = Object.freeze({ noun: 'size', heading: 'Size', all: 'All sizes', landmark: 'Battery sizes' })

const capitalized = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

/** The noun alone, for the page's description. */
export const groupNoun = (profile: ProfileId): string => (profile === 'batteries' ? BATTERY_WORDS.noun : (labelsFor(profile).groupWords?.noun ?? 'group'))

/** The words for a profile's groups; `categoryName` names the landmark when the profile names none ("Groups of trash bags"). */
export function groupWords(profile: ProfileId, categoryName: string): GroupWords {
  if (profile === 'batteries') return BATTERY_WORDS
  const named = labelsFor(profile).groupWords
  if (named === undefined) return { noun: 'group', heading: 'Group', all: 'All groups', landmark: `Groups of ${categoryName.toLowerCase()}` }
  return { noun: named.noun, heading: capitalized(named.noun), all: `All ${named.plural}`, landmark: named.landmark }
}

/** The Compare page's description, by the noun for its groups. */
export const compareDescription = (noun: string): string =>
  `Our price against the competitor's equivalent price for every matched product: by ${noun}, as a spread, and item by item.`
