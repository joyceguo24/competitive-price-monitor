import { extracted, notExtracted, type Extracted } from '../result'

/**
 * Reads a sitemap file (sitemaps.org 0.9): either an index of other sitemap
 * files or a set of page addresses. Pure: XML text in, addresses out. Only the
 * `<loc>` of each entry is read; dates and priorities are left alone.
 */

export type Sitemap = Readonly<{
  /** `index`: the addresses are sitemap files. `urlset`: the addresses are pages. */
  kind: 'index' | 'urlset'
  locations: readonly string[]
}>

/** The protocol allows 50,000 entries a file; anything far past that is not a sitemap we should trust. */
const MAX_LOCATIONS = 100_000
/** One step per character: the whitespace around an address is trimmed afterwards, not by the pattern. */
const LOCATION = /<loc>([^<]*)<\/loc>/g
const ENTITIES: Readonly<Record<string, string>> = { '&amp;': '&', '&apos;': "'", '&quot;': '"', '&gt;': '>', '&lt;': '<' }

const decode = (text: string): string => text.replace(/&(?:amp|apos|quot|gt|lt);/g, (entity) => ENTITIES[entity] ?? entity)

const rootOf = (xml: string): Sitemap['kind'] | null => {
  if (/<sitemapindex[\s>]/.test(xml)) return 'index'
  if (/<urlset[\s>]/.test(xml)) return 'urlset'
  return null
}

export function extractSitemap(xml: string): Extracted<Sitemap> {
  const kind = rootOf(xml)
  if (kind === null) return notExtracted('schema_mismatch', 'The response is not a sitemap')
  const locations = [...xml.matchAll(LOCATION)].map((match) => decode((match[1] ?? '').trim())).filter((location) => location !== '')
  if (locations.length > MAX_LOCATIONS) return notExtracted('schema_mismatch', `The sitemap lists ${locations.length} addresses, more than ${MAX_LOCATIONS}`)
  return extracted({ kind, locations })
}
