import { describe, expect, it } from 'vitest'
import { parseProductView, productsHref } from './search-params'

describe('Products page address', () => {
  it('reads the filters and the open product', () => {
    expect(parseProductView({ retailer: '2', brand: ' Duracell ', status: 'hidden', product: '17' })).toEqual({
      filters: { retailerId: 2, brand: 'Duracell', priceStatus: 'hidden' },
      productId: 17,
    })
    expect(parseProductView({})).toEqual({ filters: {}, productId: undefined })
  })

  it('reads which products to show by scope', () => {
    expect(parseProductView({ scope: 'out' }).filters).toEqual({ scope: 'out' })
    expect(parseProductView({ scope: ['incomplete', 'all'] }).filters).toEqual({ scope: 'incomplete' })
    expect(parseProductView({ scope: 'everything' }).filters).toEqual({})
    expect(productsHref({ scope: 'out', retailerId: 2 }, 5)).toBe('/products?retailer=2&scope=out&product=5')
  })

  it('reads a search, trimmed, and writes it back first in the address', () => {
    expect(parseProductView({ q: '  coppertop aa ' }).filters).toEqual({ query: 'coppertop aa' })
    expect(parseProductView({ q: ['aaa', 'aa'] }).filters).toEqual({ query: 'aaa' })
    expect(productsHref({ query: '9V & C', retailerId: 2 })).toBe('/products?q=9V+%26+C&retailer=2')
    const query = Object.fromEntries(new URLSearchParams(productsHref({ query: '100% sure', scope: 'all' }, 4).split('?')[1]))
    expect(parseProductView(query)).toEqual({ filters: { query: '100% sure', scope: 'all' }, productId: 4 })
  })

  it('takes the first value when one is repeated', () => {
    expect(parseProductView({ brand: ['HDX', 'Duracell'], retailer: ['1', '2'] }).filters).toEqual({ retailerId: 1, brand: 'HDX' })
  })

  it.each([
    [{ retailer: 'abc' }],
    [{ retailer: '-1' }],
    [{ retailer: '1.5' }],
    [{ retailer: '99999999999999999999' }],
    [{ status: 'on_sale' }],
    [{ brand: '' }],
    [{ brand: 'x'.repeat(101) }],
    [{ q: '   ' }],
    [{ q: 'x'.repeat(101) }],
    [{ product: '0' }],
  ])('ignores a value that does not validate: %j', (raw) => {
    expect(parseProductView(raw)).toEqual({ filters: {}, productId: undefined })
  })

  it('reads a category and writes it first, leaving it out when it is the default', () => {
    expect(parseProductView({ category: 'trash-bags', brand: 'Glad' }).filters).toEqual({ category: 'trash-bags', brand: 'Glad' })
    expect(parseProductView({ category: ['light-bulbs', 'batteries'] }).filters).toEqual({ category: 'light-bulbs' })
    expect(parseProductView({ category: 'Light Bulbs' })).toEqual({ filters: {}, productId: undefined })
    expect(productsHref({ category: 'trash-bags', scope: 'out' }, 3)).toBe('/products?category=trash-bags&scope=out&product=3')
    expect(productsHref({ category: undefined }, 3)).toBe('/products?product=3')
    const filters = { category: 'power-tools', query: 'drill', retailerId: 1 }
    expect(parseProductView(Object.fromEntries(new URLSearchParams(productsHref(filters, 5).split('?')[1])))).toEqual({ filters, productId: 5 })
  })

  it('writes an address that reads back the same', () => {
    const filters = { retailerId: 2, brand: 'Rayovac & Co', priceStatus: 'ok' as const }
    expect(productsHref({})).toBe('/products')
    expect(productsHref(filters)).toBe('/products?retailer=2&brand=Rayovac+%26+Co&status=ok')
    const query = Object.fromEntries(new URLSearchParams(productsHref(filters, 9).split('?')[1]))
    expect(parseProductView(query)).toEqual({ filters, productId: 9 })
  })
})
