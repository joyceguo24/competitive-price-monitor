import { type CategoryAttributes, type ProfileGroup, type ProfileLabels, type SlotName, UNKNOWN } from '../types'
import { type BagType, BAG_TYPES, capacityLabel, type Closure, type DetailKey, MULTIPLE, type ScopeReason } from './vocabulary'

/**
 * What the trash bag profile's keys and values are called on the dashboard,
 * and the groups of its overview. A value these tables do not hold (one a
 * newer version of the profile wrote) is shown in plain words, never as a key.
 */

type Words = ReadonlyMap<string, string>

const wordsOf = (table: Readonly<Record<string, string>>): Words => new Map(Object.entries(table))

const TYPE_WORDS: Readonly<Record<BagType, string>> = {
  kitchen: 'Kitchen',
  small: 'Small',
  large: 'Large and outdoor',
  contractor: 'Contractor',
  lawn_and_leaf: 'Lawn and leaf',
  paper_lawn: 'Paper lawn and leaf',
  compactor: 'Compactor',
  recycling: 'Recycling',
}

const CLOSURE_WORDS: Readonly<Record<Closure, string>> = {
  drawstring: 'Drawstring',
  flap_tie: 'Flap tie',
  twist_tie: 'Twist tie',
  handle_tie: 'Handle tie',
  none: 'No closure',
}

const SCOPE_WORDS: Readonly<Record<ScopeReason, string>> = {
  food_storage: 'Food storage bag or wrap',
  pet_waste: 'Pet waste bag or litter liner',
  other_bag: 'Another kind of bag',
  accessory: 'Ties, deodorizer or other accessory',
  trash_can: 'Trash can or other container',
  bag_holder: 'Bag holder or dispenser',
  decoration: 'Decoration',
  other_product: 'Not a bag',
  multi_size: 'Several capacities in one pack',
}

const DETAIL_WORDS: Readonly<Record<DetailKey, string>> = { scent: 'Scent', thickness_mil: 'Thickness (mil)', colour: 'Colour', material: 'Material' }

const SIZE_WORDS: Readonly<Record<string, string>> = { [MULTIPLE]: 'Several capacities', other: 'Other capacity' }

/** Maps, so a key such as "constructor" is never read off an object's prototype. */
const WORDS_BY_SLOT: Readonly<Record<SlotName, Words>> = { size: wordsOf(SIZE_WORDS), chemistry: wordsOf(TYPE_WORDS), rechargeable: wordsOf(CLOSURE_WORDS) }
const SCOPE_REASON_WORDS = wordsOf(SCOPE_WORDS)
const DETAIL_KEY_WORDS = wordsOf(DETAIL_WORDS)

/** "drum_liner" as "Drum liner". */
const plainWords = (key: string): string => {
  const spaced = key.replace(/_/g, ' ')
  return `${spaced.charAt(0).toUpperCase()}${spaced.slice(1)}`
}

const wordsIn = (words: Words, key: string): string => words.get(key) ?? plainWords(key)

function valueWords(slot: SlotName, value: string): string {
  if (value === UNKNOWN) return 'Unknown'
  return (slot === 'size' ? capacityLabel(value) : null) ?? wordsIn(WORDS_BY_SLOT[slot], value)
}

export const trashBagLabels: ProfileLabels = {
  name: 'Trash bags',
  unit: 'bag',
  units: 'bags',
  slots: { size: 'Capacity', chemistry: 'Bag type', rechargeable: 'Closure' },
  groupWords: { noun: 'bag type', plural: 'bag types', landmark: 'Bag types' },
  value: valueWords,
  scopeReason: (reason) => wordsIn(SCOPE_REASON_WORDS, reason),
  detail: (key) => wordsIn(DETAIL_KEY_WORDS, key),
}

/** The overview's groups, in display order. Paper and plastic lawn bags share a group; compactor and recycling bags are few. */
export const TRASH_BAG_GROUPS: readonly ProfileGroup[] = [
  { key: 'kitchen', label: 'Kitchen' },
  { key: 'small', label: 'Small' },
  { key: 'large', label: 'Large and outdoor' },
  { key: 'contractor', label: 'Contractor' },
  { key: 'lawn_and_leaf', label: 'Lawn and leaf' },
  { key: 'other', label: 'Other' },
]

const GROUP_OF_TYPE: Readonly<Record<BagType, string>> = {
  kitchen: 'kitchen',
  small: 'small',
  large: 'large',
  contractor: 'contractor',
  lawn_and_leaf: 'lawn_and_leaf',
  paper_lawn: 'lawn_and_leaf',
  compactor: 'other',
  recycling: 'other',
}

const isBagType = (value: string): value is BagType => (BAG_TYPES as readonly string[]).includes(value)

/** A bag's group, by its type; none for a bag whose type is not known. */
export function groupOfBag(attributes: CategoryAttributes): string | null {
  const type = attributes.chemistry.value
  return isBagType(type) ? GROUP_OF_TYPE[type] : null
}
