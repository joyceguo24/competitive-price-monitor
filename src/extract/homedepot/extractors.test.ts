import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkStore } from '@/core/prices/price-fact'
import { extractProduct, isHeldElsewhere, stockAtStore } from './product'
import { extractSearchPage } from './search'

/** The responses saved by the spike: real, with the key removed. */
const fixture = (name: string): string => readFileSync(path.join('spike/fixtures/serpapi', `${name}.json`), 'utf8')
const edited = (name: string, change: (json: Record<string, never>) => void): string => {
  const json = JSON.parse(fixture(name))
  change(json)
  return JSON.stringify(json)
}
const SEARCH = 't3-aa-store6891'
const PRODUCT = 't4-product-100232088-store6891'
const value = <T>(result: { ok: true; value: T } | { ok: false; code: string; detail: string }): T => {
  if (!result.ok) throw new Error(`expected a parse, got ${result.code}: ${result.detail}`)
  return result.value
}

describe('Home Depot search parser', () => {
  it('reads the store, the total, the next page and every product of a real page', () => {
    const page = value(extractSearchPage(fixture(SEARCH)))
    expect(page.store).toEqual({ id: '6891', name: 'Bronx Terminal' })
    expect(page.totalResults).toBe(274)
    expect(page.nextOffset).toBe(24)
    expect(page.items).toHaveLength(23)
    expect(page.rejected).toBe(0)
  })

  it('reads a product on promotion: current price, was price, badge, stock', () => {
    const [first] = value(extractSearchPage(fixture(SEARCH))).items
    expect(first).toMatchObject({
      externalId: '100232088',
      title: 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries',
      url: 'https://www.homedepot.com/p/Energizer-MAX-AA-Batteries-36-Pack-Double-A-Alkaline-Batteries-E91SBP36H/100232088',
      brandRaw: 'Energizer',
      modelRaw: 'E91SBP36H',
      position: 1,
      price: {
        priceStatus: 'ok',
        priceCents: 1587,
        regularPriceCents: 2187,
        isPromo: true,
        promoText: 'Special-Buy',
        availability: 'in_stock',
      },
    })
    expect(first.imageUrl).toMatch(/_1000\.jpg$/)
    expect(first.reviewCount).toBeGreaterThan(1000)
  })

  it('reads a product at its regular price, and one not stocked at the store', () => {
    const { items } = value(extractSearchPage(fixture(SEARCH)))
    const regular = items.find((item) => !item.price.isPromo)
    expect(regular?.price).toMatchObject({ priceStatus: 'ok', regularPriceCents: null, promoText: null })
    expect(items.some((item) => item.price.availability === 'unknown')).toBe(true)
  })

  it.each(['t1-aa-zip10451', 't2-batteries-zip10451', 't5-aa-token-cbv2-store6891', 't6-aa-keyword-token-cbv2-store6891'])(
    'parses every product of %s',
    (name) => {
      const page = value(extractSearchPage(fixture(name)))
      expect(page.items.length).toBeGreaterThanOrEqual(23)
      expect(page.rejected).toBe(0)
      expect(page.items.every((item) => item.price.priceStatus === 'ok' && (item.price.priceCents ?? 0) > 0)).toBe(true)
    },
  )

  it('shows that a call pinned by zip code alone came back for another store', () => {
    const page = value(extractSearchPage(fixture('t1-aa-zip10451')))
    expect(page.store).toEqual({ id: '2414', name: 'Bangor' })
    expect(checkStore({ id: '6891', name: null }, page.store)).toBe('wrong_store')
  })

  it('records stock held by a nearby store as out of stock at ours', () => {
    // Two products of this real page are offered for pickup at Midtown Manhattan, five miles away.
    const page = value(extractSearchPage(fixture('t5-aa-token-cbv2-store6891')))
    const availability = (id: string) => page.items.find((item) => item.externalId === id)?.price.availability
    expect(availability('333649340')).toBe('out_of_stock')
    expect(availability('333649330')).toBe('out_of_stock')
    expect(page.items.filter((item) => item.price.availability === 'in_stock')).toHaveLength(22)
    expect(page.items.every((item) => item.price.priceStatus === 'ok')).toBe(true)
  })

  it('tells another store by its name when no distance is given', () => {
    const body = edited(SEARCH, (json) => {
      const products = json.products as Record<string, unknown>[]
      products[0].pickup = { quantity: 9, store_name: 'Gun Hill Road' }
      products[1].pickup = { quantity: 9, store_name: 'Bronx Terminal' }
      products[2].pickup = { quantity: 9 }
    })
    const { items } = value(extractSearchPage(body))
    // Stock that names no store and gives no distance cannot be attributed to ours.
    expect(items.slice(0, 3).map((item) => item.price.availability)).toEqual(['out_of_stock', 'in_stock', 'unknown'])
  })

  it('reads a search that matched nothing as an empty page, not a failure', () => {
    const body = JSON.stringify({ search_metadata: { status: 'Success' }, error: "Home Depot hasn't returned any results for this query." })
    expect(value(extractSearchPage(body))).toEqual({
      store: { id: null, name: null },
      totalResults: null,
      nextOffset: null,
      items: [],
      rejected: 0,
      rejectedIds: [],
      isNoResults: true,
    })
    const otherError = JSON.stringify({ search_metadata: { status: 'Success' }, error: 'Something else went wrong' })
    expect(extractSearchPage(otherError)).toMatchObject({ ok: false, code: 'provider_error' })
  })

  it('keeps the item number of a product it rejects, when it has one', () => {
    const body = edited(SEARCH, (json) => {
      const products = json.products as Record<string, unknown>[]
      delete products[0].title
      delete products[1].product_id
    })
    const page = value(extractSearchPage(body))
    const original = value(extractSearchPage(fixture(SEARCH)))
    expect(page.rejected).toBe(2)
    expect(page.rejectedIds).toEqual([original.items[0].externalId])
    expect(original.rejectedIds).toEqual([])
  })

  it('reports the last page as having no next page', () => {
    const body = edited(SEARCH, (json) => delete (json.pagination as { next?: string }).next)
    expect(value(extractSearchPage(body)).nextOffset).toBeNull()
  })

  it('records a hidden price, an unreadable price and a sold-out item without inventing a price', () => {
    const body = edited(SEARCH, (json) => {
      const products = json.products as Record<string, unknown>[]
      delete products[0].price
      products[1].price = 9.999
      products[2].pickup = { quantity: 0 }
    })
    const { items } = value(extractSearchPage(body))
    expect(items[0].price).toMatchObject({ priceStatus: 'hidden', priceCents: null, regularPriceCents: null, isPromo: false })
    expect(items[1].price).toMatchObject({ priceStatus: 'parse_failed', priceCents: null })
    expect(items[2].price.availability).toBe('out_of_stock')
  })

  it('ignores a "was" price that is not above the current price', () => {
    const body = edited(SEARCH, (json) => {
      const products = json.products as Record<string, unknown>[]
      products[0].price_was = products[0].price
    })
    expect(value(extractSearchPage(body)).items[0].price).toMatchObject({ isPromo: false, regularPriceCents: null, promoText: null })
  })

  it('counts products that lack a required field instead of guessing', () => {
    const body = edited(SEARCH, (json) => {
      const products = json.products as Record<string, unknown>[]
      delete products[0].product_id
      products[1].title = '  '
      products[2].link = 'not a link'
    })
    const page = value(extractSearchPage(body))
    expect(page.rejected).toBe(3)
    expect(page.items).toHaveLength(20)
    expect(page.items[0].position).toBe(4)
  })

  it.each([
    ['https://evil.example/p/x/1', 'another site'],
    ['http://www.homedepot.com/p/x/1', 'not secure'],
    ['javascript:alert(1)', 'a script'],
    ['https://www.homedepot.com.evil.example/p/x/1', 'a look-alike host'],
    [`https://www.homedepot.com/p/${'x'.repeat(3_000)}`, 'an overlong address'],
  ])('rejects a product whose link is %s (%s)', (link) => {
    const body = edited(SEARCH, (json) => {
      ;(json.products as Record<string, unknown>[])[0].link = link
    })
    const page = value(extractSearchPage(body))
    expect(page.rejected).toBe(1)
    expect(page.items.every((item) => item.url.startsWith('https://www.homedepot.com/p/'))).toBe(true)
  })

  it('bounds the text it keeps and takes only secure image addresses', () => {
    const body = edited(SEARCH, (json) => {
      const products = json.products as Record<string, unknown>[]
      products[0].title = 'x'.repeat(501)
      products[1].brand = 'y'.repeat(301)
      products[2].thumbnails = [['javascript:alert(1)']]
      products[3].thumbnails = [['http://images.example/a.jpg']]
    })
    const page = value(extractSearchPage(body))
    expect(page.rejected).toBe(1)
    expect(page.items[0].brandRaw).toBeNull()
    expect(page.items[1].imageUrl).toBeNull()
    expect(page.items[2].imageUrl).toBeNull()
  })

  it('accepts a page with no products', () => {
    const body = edited(SEARCH, (json) => delete json.products)
    expect(value(extractSearchPage(body))).toMatchObject({ items: [], rejected: 0 })
  })

  it.each([
    ['not json', 'invalid_json'],
    ['[1, 2]', 'schema_mismatch'],
    ['{"error":"Your account has run out of searches."}', 'provider_error'],
    ['{"search_metadata":{"status":"Error"}}', 'provider_error'],
    ['{"search_metadata":{"status":"Success"}}', 'schema_mismatch'],
  ])('refuses %s as %s', (body, code) => {
    expect(extractSearchPage(body)).toMatchObject({ ok: false, code })
  })

  it('describes a mismatch by field name, never by value', () => {
    const body = edited(SEARCH, (json) => {
      ;(json.search_information as Record<string, unknown>).total_results = 'a-secret-looking-value'
    })
    const result = extractSearchPage(body)
    expect(result).toMatchObject({ ok: false, code: 'schema_mismatch' })
    expect(result.ok ? '' : result.detail).toContain('search_information.total_results')
    expect(result.ok ? '' : result.detail).not.toContain('a-secret-looking-value')
  })
})

describe('Home Depot product parser', () => {
  it('reads the identifiers, the price with its promotion, the pack size and the stock of a real product', () => {
    const product = value(extractProduct(fixture(PRODUCT)))
    expect(product).toMatchObject({
      externalId: '100232088',
      title: 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries',
      brandRaw: 'Energizer',
      modelRaw: 'E91SBP36H',
      upc: '00039800068194',
      upcRaw: '039800068194',
      storeSku: '553471',
      packQuantity: 36,
      reviewCount: 16070,
      price: {
        priceStatus: 'ok',
        priceCents: 1587,
        regularPriceCents: 2187,
        isPromo: true,
        promoText: 'Special-Buy',
        availability: 'in_stock',
      },
      store: { id: '6891', name: null },
      stock: { quantity: 858, storeName: 'Bronx Terminal' },
    })
    expect(product.url).toBe('https://www.homedepot.com/p/Energizer-MAX-AA-Batteries-36-Pack-Double-A-Alkaline-Batteries-E91SBP36H/100232088')
    expect(product.imageUrl).toMatch(/^https:\/\/images\.thdstatic\.com\//)
  })

  it('keeps the specification table as written', () => {
    const { specifications } = value(extractProduct(fixture(PRODUCT)))
    expect(specifications).toMatchObject({ 'Battery Size': 'AA', 'Number in Package': '36', Voltage: '1.5 volt' })
  })

  it('keeps a product code that fails its check digit out of the UPC field', () => {
    const body = edited(PRODUCT, (json) => {
      ;(json.product_results as Record<string, unknown>).upc = '039800068195'
    })
    expect(value(extractProduct(body))).toMatchObject({ upc: null, upcRaw: '039800068195' })
  })

  it('tolerates missing optional parts', () => {
    const body = edited(PRODUCT, (json) => {
      const product = json.product_results as Record<string, unknown>
      for (const key of ['upc', 'promotion', 'specifications', 'fulfillment', 'brand', 'images', 'package_quantity', 'price']) {
        delete product[key]
      }
      delete json.search_parameters
    })
    expect(value(extractProduct(body))).toMatchObject({
      upc: null,
      upcRaw: null,
      brandRaw: null,
      packQuantity: null,
      specifications: {},
      imageUrl: null,
      price: { priceStatus: 'hidden', availability: 'unknown' },
      store: { id: null, name: null },
    })
  })

  it('states a product\'s stock for our store: a nearby store\'s quantity is not ours', () => {
    const ours = value(extractProduct(fixture(PRODUCT)))
    expect(isHeldElsewhere(ours, 'Bronx Terminal')).toBe(false)
    expect(stockAtStore(ours, 'Bronx Terminal').price.availability).toBe('in_stock')
    // Without the name of our store nothing can be said either way.
    expect(stockAtStore(ours, null).price.availability).toBe('in_stock')

    const nearby = value(
      extractProduct(
        edited(PRODUCT, (json) => {
          ;((json.product_results as Record<string, unknown>).fulfillment as Record<string, unknown>).store = 'Midtown Manhattan (Relo 6177)'
        }),
      ),
    )
    expect(isHeldElsewhere(nearby, 'Bronx Terminal')).toBe(true)
    expect(stockAtStore(nearby, 'Bronx Terminal').price).toMatchObject({ availability: 'out_of_stock', priceStatus: 'ok', priceCents: 1587 })
    expect(nearby.store).toEqual({ id: '6891', name: null })
  })

  it('refuses a product whose link is not a secure Home Depot address', () => {
    for (const link of ['https://evil.example/p/1', 'javascript:alert(1)', 'not a link']) {
      const body = edited(PRODUCT, (json) => {
        ;(json.product_results as Record<string, unknown>).link = link
      })
      expect(extractProduct(body)).toEqual({ ok: false, code: 'schema_mismatch', detail: 'product_results.link: not a Home Depot address' })
    }
  })

  it('drops a specification table that is too large to be real, keeping the product', () => {
    const body = edited(PRODUCT, (json) => {
      const entries = Array.from({ length: 301 }, (_, index) => ({ name: `n${index}`, value: 'v' }))
      ;(json.product_results as Record<string, unknown>).specifications = [{ key: 'k', value: entries }]
    })
    expect(value(extractProduct(body))).toMatchObject({ externalId: '100232088', specifications: {} })
  })

  it('refuses a response without the product, and a provider error', () => {
    const body = edited(PRODUCT, (json) => delete json.product_results)
    expect(extractProduct(body)).toMatchObject({ ok: false, code: 'schema_mismatch' })
    expect(extractProduct('{"error":"Invalid API key."}')).toMatchObject({ ok: false, code: 'provider_error' })
  })
})

describe('checkStore', () => {
  it('accepts only the expected store, and treats a missing id as wrong', () => {
    expect(checkStore({ id: '6891', name: null }, { id: '6891', name: 'Bronx Terminal' })).toBe('ok')
    expect(checkStore({ id: '6891', name: 'Bronx Terminal' }, { id: '6891', name: null })).toBe('ok')
    expect(checkStore({ id: '6891', name: 'Bronx Terminal' }, { id: '6891', name: 'Bangor' })).toBe('wrong_store')
    expect(checkStore({ id: '6891', name: null }, { id: null, name: 'Bronx Terminal' })).toBe('wrong_store')
  })
})
