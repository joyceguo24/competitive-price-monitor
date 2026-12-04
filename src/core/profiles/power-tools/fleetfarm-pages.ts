import type { CatalogPage } from '@/core/sources/fleetfarm-catalog'
import { decideScope, namesPlatform, namesPower } from './scope'
import { readKind } from './tool-kind'
import { wordsOf } from './words'

/**
 * Which of Fleet Farm's product pages are DeWalt or Milwaukee power tools,
 * kits, battery packs or chargers, judged from the address alone before any
 * page is asked for. Fleet Farm's addresses are its product names, so the
 * name is read with this profile's own rules: a page whose name the
 * normalizer would set aside (a blade, a jacket, a PACKOUT box, a chainsaw)
 * is skipped, and every other page that names a tool, or a platform, is taken.
 *
 * Wide where the name cannot tell. A tool that also comes with an air motor
 * ("1/2 in. Impact Wrench") is taken: its model number, on the page, may show
 * it is corded. A ratchet or a flashlight with no platform in its name is a
 * hand tool or a flashlight, and is not.
 */

/** The two brands compared. Fleet Farm also sells Milwaukee Brewers goods, whose names open with the same word. */
const BRAND = /^(?:dewalt|milwaukee)-(?!brewers-)/

export function isPowerToolPage(page: CatalogPage): boolean {
  if (!BRAND.test(page.slug)) return false
  const words = wordsOf(page.slug)
  const kind = readKind(words)
  const isPowered = namesPower(words)
  const mayBePowered = isPowered || kind.unpowered === 'air_tool'
  const reason = decideScope({ words, kind, isPowered: mayBePowered, isOnPlatform: namesPlatform(words) })
  return reason === null && (kind.kind !== null || isPowered)
}
