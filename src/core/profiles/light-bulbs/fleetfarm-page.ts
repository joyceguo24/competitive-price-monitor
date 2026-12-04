import type { CatalogPage } from '@/core/sources/fleetfarm-catalog'

/**
 * Which of Fleet Farm's product pages are household light bulbs, judged from
 * the address alone, before any page is asked for. Wide on purpose: a page
 * that is not one costs one request and is set aside by the normalizer, while
 * a bulb missed here is never collected. So it takes a page whose name says
 * "bulb", and one that names a bulb shape, a candle tip or a wattage beside a
 * lamp word, as Fleet Farm names many of GE's bulbs ("…-br30-…-indoor-
 * floodlight-6-pk", "ge-led-5w-cac-bent-tip-sw-2ct").
 *
 * It passes by the pages the normalizer would set aside every time: vehicle
 * bulbs (most of Sylvania's), string and holiday lights, night lights,
 * fixtures, switches and plugs, tubes and pin-base capsules, heat, plant and
 * HID lamps, and the things that are bulbs of another kind (flower bulbs,
 * primer bulbs, bulb planters).
 */

const AT = String.raw`(?:^|-)`
const END = String.raw`(?:-|$)`
const words = (alternatives: string): RegExp => new RegExp(`${AT}(?:${alternatives})${END}`)

const BULB_WORD = words('bulbs?|lightbulbs?')
const LAMP_WORD = words('floodlights?|spotlights?|flood-lights?|spot-lights?|lights?|lamps?|globe')
const SHAPE = words(
  'a15|a19|a-19|a21|a23|ps25|br20|br30|br40|r14|r20|r30|r40|par16|par20|par30|par38|mr16|mr-16|gu10|b8|b10|b11|b13|ca10|ca11|cac|cam|bc|bm|f15|g16|g16-5|g25|g30|g40|st19|e12|e17|e26',
)
const CANDLE_OR_KIND = words('blunt-tip|bent-tip|flame-tip|chandelier|ceiling-fan|party-light|bug-lite|bug-light|black-light')
/** "60w", "10-5w" (10.5 W), "25-watt". */
const WATT = new RegExp(String.raw`${AT}\d{1,3}(?:-\d{1,2})?(?:w|-watts?)${END}`)
const TECHNOLOGY = words('led|incandescent|inc|halogen|cfl')

const NOT_A_HOUSEHOLD_BULB = words(
  [
    // Vehicles and boats, and their numbered bulbs (9006, H11, 194, 1156LLBP2).
    String.raw`headlights?|headlamps?|fog|tail|taillights?|turn|brake|marker|license|sealed-beam|auxiliary|automotive|motorcycle|trailer|car|truck|tractor|marine|boat|stern|mini-bulbs?|mini-lamps?|miniature|wedge|silverstar|xtravision|zevo|syled|h\d{1,2}[a-z]?|9\d{3}[a-z0-9]*|\d{3,4}[a-z]{0,4}bp\d?|bp\d?`,
    String.raw`(?:194|168|158|161|906|912|921|922|1003|1141|1154|1156|1157|1893|1895|2057|2357|2825|3047|3057|3156|3157|3457|3757|4057|4114|4157|5007|5202|6411|6418|7440|7443|7444|7506|7528)[a-z]{0,4}`,
    // Flashlight, lantern and holiday mini bulbs (a 2.5-volt bulb is written "2-5v"), strings, assortments and decorations.
    String.raw`flashlights?|lanterns?|tent|krypton|xenon|pr\d{1,2}|\d-\dv|string|strings|light-set|garland|icicles?|net-style|rope|christmas|holiday|halloween|c6|c7|c9|lights|assorted|assortment|variety|decor|decorations|ornaments?|necklace|statue|stake|warmers?|pathway|yard|fairy|twinkle|tree`,
    // Night lights, strips, switches, plugs, sockets and other accessories.
    'night-light|night-lights|nightlight|strip|strips|tape|under-cabinet|switch|dimmer|plugs?|outlet|socket|adapter|lampholder|changer|ballast|guard|fuses?',
    // Fixtures and lighting devices.
    'fixtures?|post-light|lamp-post|sconce|pendant|flush-mount|vapor-tight|wall-pack|area-light|shop-light|wraparound|troffer|downlight|recessed|integrated|head|solar|work-light|worklight|portable|cordless|rechargeable|bionic',
    // Tubes, pin-base capsules and tubular or indicator shapes outside the vocabulary.
    String.raw`tubes?|circline|u-bent|u6|biax|linear|fluorescent|t\d{1,2}[a-z]{0,2}|s\d{1,2}|g4|g8|g9|gy-?6|r7s|bi-pin|mini-can|e11|e39|mogul|double-ended`,
    // HID, corn, panel and multi-beam utility lamps; heat and plant lamps.
    'hid|metal-halide|sodium|mercury|multi-vapor|lucalox|corn|panel|multi-beam|utility-light|high-bay|ufo|heat|heat-lamp|brooder|infrared|ceramic|reptile|grow|plant|plants|aquarium|hydroponic|flowers?|fruits?',
    // Bulbs of another kind, and other things named after one.
    String.raw`primer|planter|tone|food|lbs?|beets|seeds?|purge|filler|drain|trap|zapper|insect|bait|jig|bobber|helmet|insulation|paint|plunger|sprinkles|icing|cocktail|mixers?`,
  ].join('|'),
)

function isNamedAsBulb(slug: string): boolean {
  if (BULB_WORD.test(slug)) return true
  const hasWattage = WATT.test(slug)
  const hasTechnology = TECHNOLOGY.test(slug)
  if (SHAPE.test(slug)) return hasWattage || hasTechnology || LAMP_WORD.test(slug)
  if (CANDLE_OR_KIND.test(slug)) return hasWattage || hasTechnology
  return hasWattage && hasTechnology && LAMP_WORD.test(slug)
}

/** True when the page's name reads as a household light bulb. */
export function isLightBulbPage(page: CatalogPage): boolean {
  return isNamedAsBulb(page.slug) && !NOT_A_HOUSEHOLD_BULB.test(page.slug)
}
