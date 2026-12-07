import type { CatalogPage } from '@/core/sources/fleetfarm-catalog'

/**
 * Which of Fleet Farm's product pages are trash bags, judged from the address
 * alone, before any page is asked for, after the batteries' test
 * (`src/core/sources/fleetfarm-catalog.ts`). Wide on purpose: a page that is
 * not a bag we compare costs one request and is set aside by the normalizer's
 * scope rules, while a bag missed here is never collected.
 *
 * A page is taken when its name says it is a bag or liner and says what for
 * (trash, a kitchen, a lawn, a closure, a capacity in gallons). Glad names
 * some kitchen bags with no bag word at all ("Glad 68 Ct 13 Gallon Tall
 * Kitchen"), so a capacity beside one of the bag lines' or closures' names
 * is enough too. Cans, holders, food and pet bags and other bags are passed by.
 */

const AT = String.raw`(?:^|-)`
const END = String.raw`(?=-|$)`
const words = (alternatives: string): RegExp => new RegExp(`${AT}(?:${alternatives})${END}`)

const BAG = words('bags?|liners?|sacks?|sak')
const TRASH_USE = words(
  [
    'trash|garbage|refuse|waste|wastebasket|kitchen|contractor|compactor|lawn|leaf|leaves|yard|recycling|drum|clean-up|cleanup|can-liners?',
    'drawstring|draw-string|flap-tie|flap-top|twist-tie|wing-tie|quick-tie|gal|gallons?',
  ].join('|'),
)
const GALLONS = words('gal|gallons?')
const LINE_OR_CLOSURE = words('tall-kitchen|forceflex|force-flex|odorshield|odor-shield|drawstring|draw-string|draw-sring|quick-tie|flap-tie|twist-tie|wing-tie')

/** A can, bin or wastebasket, unless the name goes on to say it is the liner or bag for one ("trash-can-liner"). */
const CONTAINER = /(?:^|-)(?:cans?|bins?|wastebaskets?|waste-baskets?)(?=-|$)(?!-(?:liners?|bags?)(?:-|$))/

const NOT_A_TRASH_BAG = words(
  [
    // Containers and their parts, and reusable car bags.
    'receptacles?|dumpsters?|dolly|step-on|stepon|lids?|hanging|car|vehicle|headrest',
    'holders?|dispensers?|frames?|stands?|racks?|hoops?|caddy',
    // Food bags and wraps.
    'freezer|storage|slider|zipper|zip|reclosable|sandwich|snack|food|foodsaver|gamesaver|vacuum|sealer|press-n-seal|wrap|clingwrap|oven|produce|lunch|bread|quart|qt|containers?|refill',
    'pets?|dogs?|doggie|puppy|cats?|kitty|litter|poop|scoop|diaper|doodie|toilet',
    // Bags for something else, and the tool kits sold in a "contractor bag".
    'backpacks?|dust|vac|vacs|shop-vac|filters?|tackle|duffel|duffle|tote|gift|treats?|sand|sandbags?|ice|tools?|kit|combo|drill|impact|cooler|insulated|dry|waterproof',
    'decoy|mesh|burlap|game|seed|fertilizer|mulch|soil|lbs?|oz|cu-ft|tarp|shower|shelf|drawer|paint|pail|towel|grill|grease|cooker|cupcake|socks?|gloves?',
  ].join('|'),
)

/** True when the page's name reads as a trash bag. */
export function isTrashBagPage(page: CatalogPage): boolean {
  const { slug } = page
  const isNamed = (BAG.test(slug) && TRASH_USE.test(slug)) || (GALLONS.test(slug) && LINE_OR_CLOSURE.test(slug))
  return isNamed && !CONTAINER.test(slug) && !NOT_A_TRASH_BAG.test(slug)
}
