import { describe, expect, it } from 'vitest'
import {
  detailRequest,
  formatRequestSpec,
  listingRequest,
  offsetOf,
  parseRequestSpec,
  RequestSpecError,
  withOffset,
} from './serpapi-request'

const STORE = { storeId: '6891', zip: '10451' }

describe('data API request text', () => {
  it('reads an entry point however its spaces were encoded', () => {
    expect(parseRequestSpec('serpapi:home_depot?q=AA%20batteries')).toEqual({ engine: 'home_depot', params: { q: 'AA batteries' } })
    expect(parseRequestSpec('serpapi:home_depot?q=AA+batteries').params.q).toBe('AA batteries')
  })

  it('writes parameters in one fixed order, so the same request is always the same text', () => {
    const one = formatRequestSpec({ engine: 'home_depot', params: { store_id: '6891', q: 'batteries', nao: '0' } })
    const two = formatRequestSpec({ engine: 'home_depot', params: { nao: '0', q: 'batteries', store_id: '6891' } })
    expect(one).toBe('serpapi:home_depot?nao=0&q=batteries&store_id=6891')
    expect(two).toBe(one)
  })

  it('builds a page request pinned to the store', () => {
    expect(listingRequest('serpapi:home_depot?q=batteries', STORE, 24, 24)).toBe(
      'serpapi:home_depot?delivery_zip=10451&nao=24&ps=24&q=batteries&store_id=6891',
    )
    expect(listingRequest('serpapi:home_depot?q=batteries', { storeId: '6891', zip: null }, 0, 24)).toBe(
      'serpapi:home_depot?nao=0&ps=24&q=batteries&store_id=6891',
    )
  })

  it('builds a product request pinned to the store', () => {
    expect(detailRequest('100232088', STORE)).toBe(
      'serpapi:home_depot_product?delivery_zip=10451&product_id=100232088&store_id=6891',
    )
  })

  it('moves a page request to another offset and changes nothing else', () => {
    const first = listingRequest('serpapi:home_depot?q=batteries', STORE, 0, 24)
    expect(withOffset(first, 48)).toBe(listingRequest('serpapi:home_depot?q=batteries', STORE, 48, 24))
    expect(() => withOffset(first, -24)).toThrow(RequestSpecError)
  })

  it('reads the page offset back', () => {
    expect(offsetOf(listingRequest('serpapi:home_depot?q=batteries', STORE, 48, 24))).toBe(48)
    expect(offsetOf('serpapi:home_depot?q=batteries')).toBe(0)
  })

  it.each([
    ['https://serpapi.com/search.json?q=x', 'not our scheme'],
    ['serpapi:google?q=x', 'an engine we do not use'],
    ['serpapi:home_depot?q=x&api_key=secret', 'a credential'],
    ['serpapi:home_depot?q=x&engine=google', 'an engine override'],
    ['serpapi:home_depot?q=x&q=y', 'a repeated parameter'],
    ['serpapi:home_depot?q=x?nao=24', 'a second question mark'],
    ['serpapi:home_depot/../account?q=x', 'a path'],
  ])('refuses %s (%s)', (spec) => {
    expect(() => parseRequestSpec(spec)).toThrow(RequestSpecError)
  })

  it('refuses a bad offset, a bad product id, and a product call as an entry point', () => {
    expect(() => listingRequest('serpapi:home_depot?q=x', STORE, -1, 24)).toThrow(RequestSpecError)
    expect(() => listingRequest('serpapi:home_depot?q=x', STORE, 1.5, 24)).toThrow(RequestSpecError)
    expect(() => listingRequest('serpapi:home_depot_product?product_id=1', STORE, 0, 24)).toThrow(RequestSpecError)
    expect(() => detailRequest('12a', STORE)).toThrow(RequestSpecError)
    expect(() => offsetOf('serpapi:home_depot?q=x&nao=abc')).toThrow(RequestSpecError)
  })
})
