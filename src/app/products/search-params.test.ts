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
    [{ product: '0' }],
  ])('ignores a value that does not validate: %j', (raw) => {
    expect(parseProductView(raw)).toEqual({ filters: {}, productId: undefined })
  })

  it('writes an address that reads back the same', () => {
    const filters = { retailerId: 2, brand: 'Rayovac & Co', priceStatus: 'ok' as const }
    expect(productsHref({})).toBe('/products')
    expect(productsHref(filters)).toBe('/products?retailer=2&brand=Rayovac+%26+Co&status=ok')
    const query = Object.fromEntries(new URLSearchParams(productsHref(filters, 9).split('?')[1]))
    expect(parseProductView(query)).toEqual({ filters, productId: 9 })
  })
})
