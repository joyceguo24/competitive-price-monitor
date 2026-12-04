import { canonicalizeText } from '@/core/text/text'
import type { ScopeReason } from './vocabulary'

/**
 * The trash bag profile's scope rules, after the batteries'
 * (`src/core/normalize/scope.ts`): a product is compared unless a rule here
 * names what else it is, and the first rule that applies gives the reason.
 * Setting a bag aside by mistake is worse than keeping something else by
 * mistake, since a product set aside is never looked at again, so each rule
 * names a product, not a word that also turns up on bags.
 *
 * Bags name the cans they fit ("Trash Can Liner", "for Kitchen Trash Can",
 * "Fits 30 Gal. Bins") and the box they come in ("Dispenser Box"). Those
 * phrases are blanked out first, so only a can or a dispenser that is the
 * product sets it aside.
 */

const FITS = /\b(?:for|fits?|fitting)\s+(?:[a-z0-9.&'-]+\s+){0,5}?(?:cans?|bins?|wastebaskets?|containers?|receptacles?)\b/g
/** "Twist Ties for Trash Bags": the bags an accessory is for. */
const FOR_BAGS = /\bfor\s+(?:[a-z0-9.&'-]+\s+){0,3}?(?:bags|liners)\b/g
const CAN_LINER = /\b(?:cans?|bins?|wastebaskets?|waste baskets?)\s+(?:liners?|bags?)\b/g
const BOXED = /\bdispenser\s+(?:box|pack|roll|carton)\b/g

/** Food bags and wraps from the makers of trash bags. "Food waste bags" are compost bags, so "food" alone is not enough. */
const FOOD_STORAGE =
  /\b(?:freezer|sandwich|snack|slider|zipper|zip-?top|ziploc|reclosable)\b|\bstorage bags?\b|\bfood (?:storage|containers?|bags?)\b|press'?n'? ?seal|\bcling ?wrap\b|\bplastic wrap\b|\bfoil\b|\boven bags?\b|\bvacuum seal(?:er)?\b|\bproduce bags?\b/
const PET_WASTE = /\b(?:pet|dog|doggie|doggy|puppy)\s+(?:waste|poop|clean-?up)\b|\bpoop\b|\bpooper|\blitter\s+(?:box|pan)\b|\bcat\s+pan\b|\bscoop\s+bags?\b|\bwaste\s+pick-?up\b/
const OTHER_BAG = new RegExp(
  [
    String.raw`\bbackpacks?\b`,
    String.raw`\bsand ?bags?\b`,
    String.raw`\bice bags?\b`,
    String.raw`\bpoly bags?\b`,
    String.raw`\bdust (?:collection |filter )?bags?\b`,
    String.raw`\bshop[- ]?vacs?\b`,
    String.raw`\bgift bags?\b`,
    String.raw`\b(?:tote|duffel|duffle|tackle|laundry|garment|lunch|cooler|grocery|shopping)\b`,
    String.raw`\btool (?:bags?|totes?|pouch|belt)\b`,
    String.raw`\b(?:pail|paint|cooker|roaster|shelf|drawer|shower) liners?\b`,
    String.raw`\btree (?:removal|disposal) bags?\b`,
    String.raw`\b(?:mesh|burlap) bags?\b`,
    String.raw`\b(?:grass catcher|mower|sweeper)\b`,
    String.raw`\bcu\.? ?ft\b|\bcubic f(?:ee|oo)t\b`,
    String.raw`\btarps?\b`,
    String.raw`\b(?:toilet|commode|doodie|diaper)\b`,
  ].join('|'),
)
/** Deodorizers and loose ties, sold for bags and cans. A bag's title may name them too ("with Twist Ties", "with Febreze Odor Eliminator"). */
const ACCESSORY = /\bdeodori[sz](?:ers?|ing discs?)\b|\bfresheners?\b|\bodor (?:eliminators?|absorbers?|removers?)\b|\b(?:twist[- ])?ties\b/
/** Bags are sold by the box, so their titles say "bags"; "Trash Bag Twist Ties" are ties. */
const BAGS_WORD = /\b(?:bags|liners|sacks)\b/
/** A can, its parts, or a reusable bag that hangs in a car: containers, not liners. */
const TRASH_CAN =
  /\b(?:trash|garbage|waste|kitchen|step|step-on|recycling|outdoor|wheeled|metal|plastic|steel|galvanized|round|rectangular|slim|swing|touch|pedal)\s+(?:top\s+)?cans?\b|\bwaste ?baskets?\b|\b(?:trash|garbage|waste|recycling|compost)\s+bins?\b|\breceptacles?\b|\bdumpsters?\b|\b(?:lids?|dolly|dollies)\b|\b(?:car|vehicle|headrest|hanging)\b/
const BAG_HOLDER = /\b(?:holders?|dispensers?|frames?|hoops?|caddy|caddies|funnels?|chutes?|bag stands?|bag racks?|bag butler|bag buddy)\b/
const DECORATION = /\bpumpkin\s+(?:lawn|leaf)\b|\bjack[- ]o[- ]lantern\b|\bhalloween\b|\bdecorati(?:ve|on)\b/
const OTHER_PRODUCT = /\bgarbage dispos(?:al|er)s?\b|\bdisposers?\b|\bgrabbers?\b|\breachers?\b|\blitter picker\b|\btrash compactors?\b(?!\s+(?:bags?|liners?))|\bgarbage trucks?\b|\btrash pumps?\b/

type ScopeRule = Readonly<{ reason: ScopeReason; applies: (text: string, isMultiSize: boolean) => boolean }>

const SCOPE_RULES: readonly ScopeRule[] = [
  { reason: 'food_storage', applies: (text) => FOOD_STORAGE.test(text) },
  { reason: 'pet_waste', applies: (text) => PET_WASTE.test(text) },
  { reason: 'other_bag', applies: (text) => OTHER_BAG.test(text) },
  // An accessory is the product only when the title names no bags.
  { reason: 'accessory', applies: (text) => ACCESSORY.test(text) && !BAGS_WORD.test(text) },
  { reason: 'trash_can', applies: (text) => TRASH_CAN.test(text) },
  { reason: 'bag_holder', applies: (text) => BAG_HOLDER.test(text) },
  { reason: 'decoration', applies: (text) => DECORATION.test(text) },
  { reason: 'other_product', applies: (text) => OTHER_PRODUCT.test(text) },
  { reason: 'multi_size', applies: (_text, isMultiSize) => isMultiSize },
]

/** The reason a product is not compared, or null when it is. */
export function decideScope(title: string, isMultiSize: boolean): ScopeReason | null {
  const text = [FITS, FOR_BAGS, CAN_LINER, BOXED].reduce((rest, phrase) => rest.replace(phrase, ' '), canonicalizeText(title))
  return SCOPE_RULES.find((scopeRule) => scopeRule.applies(text, isMultiSize))?.reason ?? null
}
