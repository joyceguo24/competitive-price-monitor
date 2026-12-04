import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { looksLikeBotCheck } from '../bot-check'
import { extractProductPage } from './product-page'
import { extractSitemap } from './sitemap'

const FIXTURES = path.resolve(import.meta.dirname, '../../../tests/fixtures/replay/fleetfarm')
const fixture = (name: string): string => readFileSync(path.join(FIXTURES, name), 'utf8')
const SITE = 'https://www.fleetfarm.com'

const pageOf = (name: string, url: string) => {
  const result = extractProductPage(fixture(name), `${SITE}${url}`)
  if (!result.ok) throw new Error(`${name}: ${result.detail}`)
  return result.value
}

describe('Fleet Farm product page', () => {
  it('reads the product, its barcode and its online price from the JSON-LD', () => {
    expect(pageOf('page-duracell-aa-20.html', '/detail/duracell-coppertop-aa-batteries-20-pk/0000000068567')).toEqual({
      externalId: '0000000068567',
      // The data leaves the brand out of the name; the page's own title puts it in front.
      title: 'Duracell Coppertop AA Batteries - 20 Pk',
      url: `${SITE}/detail/duracell-coppertop-aa-batteries-20-pk/0000000068567`,
      brandRaw: 'Duracell',
      modelRaw: 'MN1500B20Z',
      upc: '00041333758640',
      upcRaw: '041333758640',
      imageUrl: 'https://media.fleetfarm.com/image/upload/v1747923441/SKU_Assets/008093452.jpg',
      rating: null,
      reviewCount: null,
      price: { priceStatus: 'ok', priceCents: 2049, regularPriceCents: null, isPromo: false, promoText: null, availability: 'in_stock' },
      hasProductData: true,
    })
  })

  it('takes the first valid barcode when the page gives two', () => {
    const product = pageOf('page-energizer-max-aa-16.html', '/detail/energizer-max-aa-alkaline-batteries-16-pk/0000000218193')
    expect(product.upc).toBe('00039800103024')
    expect(product.upcRaw).toBe('039800103024,039800108036')
    expect(product).toMatchObject({ brandRaw: 'Energizer', modelRaw: 'E91LP-16', title: 'Energizer MAX AA Alkaline Batteries - 16 Pk' })
    expect(product.price).toMatchObject({ priceStatus: 'ok', priceCents: 1079 })
  })

  it('reads a store brand and a coin cell as any other product', () => {
    expect(pageOf('page-powermax-aa-48.html', '/detail/powermax-aa-alkaline-batteries-48-pk/0000101809399')).toMatchObject({
      externalId: '0000101809399',
      brandRaw: 'Powermax',
      modelRaw: 'PM98274',
      price: { priceStatus: 'ok', priceCents: 1799 },
    })
    expect(pageOf('page-energizer-2032-2.html', '/detail/energizer-2032-3v-lithium-coin-batteries-2-pk/0000000069516')).toMatchObject({
      modelRaw: '2032BP-2N',
      upc: '00039800032805',
      price: { priceStatus: 'ok', priceCents: 439 },
    })
  })

  it('gives no price for a page that sells several variants at a low and a high price', () => {
    const product = pageOf('page-energizer-max-c.html', '/detail/energizer-max-c-cell-alkaline-batteries/0000000069588')
    expect(product.price).toEqual({ priceStatus: 'range', priceCents: null, regularPriceCents: null, isPromo: false, promoText: null, availability: 'out_of_stock' })
    expect(product.upc).toBeNull()
    expect(product.upcRaw).toBeNull()
  })

  it('reads a product page with no product data as a product that shows no price', () => {
    expect(pageOf('page-eveready-9v-1.html', '/detail/eveready-gold-9v-alkaline-battery-1-pk-/0000000236152')).toEqual({
      externalId: '0000000236152',
      title: 'Eveready Gold 9V Alkaline Battery - 1 Pk.',
      url: `${SITE}/detail/eveready-gold-9v-alkaline-battery-1-pk-/0000000236152`,
      brandRaw: null,
      modelRaw: null,
      upc: null,
      upcRaw: null,
      imageUrl: 'https://media.fleetfarm.com/image/upload/v1643033847/SKU_Assets/100491257.jpg',
      rating: null,
      reviewCount: null,
      price: { priceStatus: 'unavailable', priceCents: null, regularPriceCents: null, isPromo: false, promoText: null, availability: 'unknown' },
      hasProductData: false,
    })
  })

  it('completes a head title the site cut short from the name in the page\'s own data, keeping the brand in front', () => {
    const head = `<title>Energizer Ultimate Lithium AAA Batteries - 12… | Fleet Farm</title><link rel="canonical" href="${SITE}/detail/x/0000000310494"/>`
    // As the page carries it: JSON inside a script's string, its quotes escaped and "&" written \u0026.
    const payload = String.raw`<script>self.__next_f.push([1,"{\"model\":\"no-result\",\"data\":{\"productCode\":\"0000000310494\",\"productName\":\"Ultimate Lithium AAA Batteries - 12 Pk \u0026 more\"}}"])</script>`
    const page = extractProductPage(`<html><head>${head}</head><body>${payload}</body></html>`, `${SITE}/detail/x/0000000310494`)
    expect(page.ok && page.value.title).toBe('Energizer Ultimate Lithium AAA Batteries - 12 Pk & more')
    // Without the name in the page's data, the title is kept as the head gives it.
    const bare = extractProductPage(`<html><head>${head}</head></html>`, `${SITE}/detail/x/0000000310494`)
    expect(bare.ok && bare.value.title).toBe('Energizer Ultimate Lithium AAA Batteries - 12…')
  })

  it('refuses a page whose canonical link names a list, whatever address was asked for', () => {
    const head = `<title>Search results | Fleet Farm</title><link rel="canonical" href="${SITE}/search/batteries"/>`
    expect(extractProductPage(`<html><head>${head}</head></html>`, `${SITE}/detail/aa/12`)).toMatchObject({ ok: false, code: 'schema_mismatch' })
    expect(extractProductPage(`<html><head>${head}</head>${product({})}</html>`, URL_42)).toMatchObject({ ok: false, code: 'schema_mismatch' })
  })

  it('refuses a page that names no product', () => {
    const result = extractProductPage(fixture('page-gone.html'), `${SITE}/somewhere`)
    expect(result).toMatchObject({ ok: false, code: 'schema_mismatch' })
  })

  const product = (fields: Record<string, unknown>, head = '') =>
    `<html><head>${head}</head><body><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: 'AA 4 Pk', sku: '0000000000042', ...fields })}</script></body></html>`
  const URL_42 = `${SITE}/detail/aa-4-pk/0000000000042`

  it.each([
    ['a price in another currency', { offers: { price: 5, priceCurrency: 'CAD' } }, 'parse_failed'],
    ['a price of nothing', { offers: { price: 0, priceCurrency: 'USD' } }, 'parse_failed'],
    ['an offer without a price', { offers: { availability: 'https://schema.org/InStock' } }, 'hidden'],
    ['no offer at all', {}, 'unavailable'],
    ['a low and a high price that agree', { offers: { lowPrice: '3.99', highPrice: 3.99 } }, 'ok'],
    ['two offers that disagree', { offers: [{ price: 3 }, { price: 4 }] }, 'range'],
    ['two offers that agree', { offers: [{ price: 3 }, { price: 3 }] }, 'ok'],
  ])('reads %s', (_name, fields, status) => {
    const result = extractProductPage(product(fields), URL_42)
    expect(result.ok && result.value.price.priceStatus).toBe(status)
  })

  it.each([
    ['https://schema.org/LimitedAvailability', 'limited'],
    ['http://schema.org/SoldOut', 'out_of_stock'],
    ['https://schema.org/InStoreOnly', 'in_stock'],
    ['https://schema.org/Something', 'unknown'],
  ])('reads the stock %s', (availability, expected) => {
    const result = extractProductPage(product({ offers: { price: 2, availability } }), URL_42)
    expect(result.ok && result.value.price.availability).toBe(expected)
  })

  it('keeps a name that already opens with its brand', () => {
    const named = extractProductPage(product({ name: 'Rayovac AA 4 Pk', brand: { name: 'rayovac' } }), URL_42)
    expect(named.ok && named.value.title).toBe('Rayovac AA 4 Pk')
    const unbranded = extractProductPage(product({ name: 'AA 4 Pk' }), URL_42)
    expect(unbranded.ok && unbranded.value.title).toBe('AA 4 Pk')
  })

  it('reads a product inside a list or an @graph, a brand given as text, and a rating', () => {
    const graph = `<script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'Organization' }, { '@type': ['Product'], name: 'AA', productID: '7', brand: 'Rayovac', image: 'https://img/x.jpg', aggregateRating: { ratingValue: '4.5', ratingCount: 12 } }] })}</script>`
    const result = extractProductPage(`<html>${graph}</html>`, `${SITE}/detail/aa/7`)
    expect(result.ok && result.value).toMatchObject({ externalId: '7', brandRaw: 'Rayovac', imageUrl: 'https://img/x.jpg', rating: 4.5, reviewCount: 12, url: `${SITE}/detail/aa/7` })
    const listed = `<script type="application/ld+json">${JSON.stringify([{ '@type': 'Product', name: 'AA', sku: '8' }])}</script>`
    expect(extractProductPage(listed, `${SITE}/detail/aa/8`)).toMatchObject({ ok: true, value: { externalId: '8' } })
  })

  it('refuses a product with no item number, an item number that is not one, or no address on the site', () => {
    const noNumber = `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', name: 'AA' })}</script>`
    expect(extractProductPage(noNumber, `${SITE}/somewhere`)).toMatchObject({ ok: false, code: 'schema_mismatch' })
    expect(extractProductPage(product({ sku: 'no such/number' }), URL_42)).toMatchObject({ ok: false, code: 'schema_mismatch' })
    expect(extractProductPage(product({}), 'https://example.com/detail/aa/0000000000042')).toMatchObject({ ok: false, code: 'schema_mismatch' })
    expect(extractProductPage(product({ name: '' }), URL_42)).toMatchObject({ ok: false, code: 'schema_mismatch' })
  })

  it('skips a JSON-LD block that is not JSON, and a barcode that does not check out', () => {
    const broken = `<script type="application/ld+json">{not json</script>${product({ gtin13: '041333758641' })}`
    const result = extractProductPage(broken, URL_42)
    expect(result.ok && result.value.upc).toBeNull()
    expect(result.ok && result.value.upcRaw).toBe('041333758641')
  })

  it('stands up to a hostile page: references past the last character, names an object inherits, deep nesting, other image schemes', () => {
    const head = `<title>A &#x110000; &#99999999; &constructor; AA | Fleet Farm</title><link rel="canonical" href="${SITE}/detail/aa/11"/><meta property="og:image" content="javascript:alert(1)"/>`
    expect(extractProductPage(`<html><head>${head}</head></html>`, `${SITE}/detail/aa/11`)).toMatchObject({
      ok: true,
      value: { title: 'A &#x110000; &#99999999; &constructor; AA', imageUrl: null },
    })
    for (const availability of ['constructor', '__proto__', 'toString']) {
      const result = extractProductPage(product({ offers: { price: 2, availability } }), URL_42)
      expect(result.ok && result.value.price.availability).toBe('unknown')
    }
    const nested = `<script type="application/ld+json">${'['.repeat(5_000)}${']'.repeat(5_000)}</script>${product({})}`
    expect(extractProductPage(nested, URL_42)).toMatchObject({ ok: true, value: { externalId: '0000000000042' } })
    expect(extractProductPage(product({ image: 'http://media.fleetfarm.com/a.jpg' }), URL_42)).toMatchObject({ ok: true, value: { imageUrl: null } })
  })

  it('reads a page of five megabytes of unclosed openers quickly', () => {
    const started = performance.now()
    const hostile = `<html><head><title>${' '.repeat(1_000_000)}${'<script type="application/ld+json">'.repeat(100_000)}<meta property="og:title" content="${'x'.repeat(1_000_000)}`
    expect(extractProductPage(hostile, `${SITE}/somewhere`)).toMatchObject({ ok: false })
    expect(performance.now() - started).toBeLessThan(1_000)
  })

  it('decodes the character references of a page head', () => {
    const head = `<title>Tom &amp; Jerry&#39;s &#x41;A &lt;4&gt; | Fleet Farm</title><link rel="canonical" href="${SITE}/detail/aa/9"/>`
    expect(extractProductPage(`<html><head>${head}</head></html>`, `${SITE}/detail/aa/9`)).toMatchObject({ ok: true, value: { title: "Tom & Jerry's AA <4>", externalId: '9' } })
  })
})

describe('bot checks', () => {
  it('tells a bot check or a waiting room from a normal page, which also loads the detection script', () => {
    expect(looksLikeBotCheck(fixture('page-duracell-aa-20.html'))).toBe(false)
    expect(looksLikeBotCheck('<script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script>')).toBe(false)
    expect(looksLikeBotCheck('<html><head><title>Just a moment...</title></head></html>')).toBe(true)
    expect(looksLikeBotCheck('<script>window._cf_chl_opt={}</script>')).toBe(true)
    // A Turnstile widget alone is a form, such as a newsletter sign-up, not a check.
    expect(looksLikeBotCheck('<div class="cf-turnstile"></div>')).toBe(false)
    expect(looksLikeBotCheck('<p>You are now in line.</p>')).toBe(true)
  })
})

describe('Fleet Farm sitemap', () => {
  it('reads an index of sitemap files', () => {
    expect(extractSitemap(fixture('sitemap.xml'))).toEqual({
      ok: true,
      value: { kind: 'index', locations: [`${SITE}/sitemap/0.xml`, `${SITE}/sitemap/1.xml`] },
    })
  })

  it('reads a set of page addresses', () => {
    const result = extractSitemap(fixture('sitemap-1.xml'))
    expect(result.ok && result.value.kind).toBe('urlset')
    expect(result.ok && result.value.locations).toHaveLength(13)
    expect(result.ok && result.value.locations[0]).toBe(`${SITE}/detail/duracell-coppertop-aa-batteries-20-pk/0000000068567`)
  })

  it('decodes entities, and refuses what is not a sitemap', () => {
    expect(extractSitemap('<urlset><url><loc> https://x.test/a?b=1&amp;c=2 </loc></url><url><loc></loc></url></urlset>')).toEqual({
      ok: true,
      value: { kind: 'urlset', locations: ['https://x.test/a?b=1&c=2'] },
    })
    expect(extractSitemap('<html>Not here</html>')).toMatchObject({ ok: false, code: 'schema_mismatch' })
    const huge = `<urlset>${'<url><loc>https://x.test/a</loc></url>'.repeat(100_001)}</urlset>`
    expect(extractSitemap(huge)).toMatchObject({ ok: false, code: 'schema_mismatch' })
  })
})
