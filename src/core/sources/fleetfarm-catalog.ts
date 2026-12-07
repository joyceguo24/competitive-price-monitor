/**
 * Which of Fleet Farm's product pages are consumer batteries, judged from the
 * address alone, before any page is asked for (design decision 21). The site
 * lists about 140,000 product pages in its sitemap and its category listings
 * load through an address its robots.txt closes, so the address is all there
 * is to go on. The test is wide on purpose: a page that turns out not to be a
 * battery we compare costs one request and is set aside by the normalizer's
 * scope rules, while a battery missed here is never collected.
 */

/** A product page: `/detail/<words of the name>/<item number>`. */
const PRODUCT_PATH = /^\/detail\/([a-z0-9-]+)\/([0-9]{1,20})\/?$/

const AT = String.raw`(?:^|-)`
const END = String.raw`(?:-|$)`
const words = (alternatives: string): RegExp => new RegExp(`${AT}(?:${alternatives})${END}`)

/** The name says it is a battery or a cell. */
const BATTERY_WORD = words(String.raw`batter(?:y|ies)|lithium-coin|button-cells?`)

/** The name says which battery: a size we sell, a coin or button cell, a photo or lantern cell, or an alkaline cell of any size. */
const BATTERY_KIND = words(
  String.raw`aaaa|aaa|aa|c|d|n|9v|9-volt|cr\d{1,4}a?|dl\d{3,4}a?|\d{4}|a\d{2,3}|lr\d{2,4}|sr\d{2,4}|123a?|coin|button|hearing-aid|silver-oxide|miniature|photo|lantern|6-volt|6v|alkaline`,
)

/** Things that carry a battery word and are not batteries we sell: devices, chargers, vehicle and tool batteries, fences. */
const NOT_A_CELL = words(
  [
    'operated|b-o|charger|chargers|charging|light|lights|flashlight|headlamp|headlight|spotlight|search-light',
    'heated|gloves?|socks?|mittens?|slippers?|scarf|toy|pump|fence|fencers?|solar|gel|mower|tool|drill',
    'alarm|detector|power-bank|power-station|inverter|kit|lfp|tester|holder|case|organizer|camera|feeder',
    'repeller|collars?|elite|ducer|garland|decor|clock|remote|scope|sight|agm|cca|grp|group|marine|rv',
    'deep-cycle|powersport|atv|utv|motorcycle|lawn|garden|tractor|utility|starting|cranking|jump|starter',
    'booster|car|truck|automotive|trolling|golf|wheelchair|ups|sla|sealed|lead-acid|lithium-ion|li-ion',
    'nicad|cartridge|trail|game|decoy|duck',
    // Tool and vehicle voltages. A 12-volt cell is left in: Duracell's MN21/23 remote cell is one.
    String.raw`\d+(?:-\d+)?ah|20v|24v|36v|40v|56v|60v|80v`,
  ].join('|'),
)

export type CatalogPage = Readonly<{ path: string; slug: string; itemNumber: string }>

/** A product page of the site, from an address in its sitemap; null for any other address or host. */
export function catalogPageOf(location: string, siteHost: string): CatalogPage | null {
  let url: URL
  try {
    url = new URL(location)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname !== siteHost || url.search !== '' || url.hash !== '') return null
  const match = PRODUCT_PATH.exec(url.pathname)
  if (match === null) return null
  return { path: url.pathname, slug: match[1] ?? '', itemNumber: match[2] ?? '' }
}

/** True when the page's name reads as a consumer battery. */
export function isBatteryPage(page: CatalogPage): boolean {
  return BATTERY_WORD.test(page.slug) && BATTERY_KIND.test(page.slug) && !NOT_A_CELL.test(page.slug)
}
