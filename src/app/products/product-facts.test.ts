import { describe, expect, it } from 'vitest'
import type { ProductDetail } from '@/db/queries/product-list'
import { formatDate, formatDateTime } from '@/lib/format'
import { productFacts } from './product-facts'

const FIRST_SEEN = Date.UTC(2026, 10, 25, 4, 44, 58)
const LAST_SEEN = Date.UTC(2026, 10, 25, 16, 35, 31)
const DETAILS_AT = Date.UTC(2026, 10, 27, 19, 57, 2)

const product = (overrides: Partial<ProductDetail> = {}): ProductDetail => ({
  id: 7,
  retailerName: 'Home Depot',
  externalId: '100006071',
  title: 'MAX AA Batteries (8-Pack), Double A Alkaline Batteries',
  brand: 'Energizer',
  model: 'E91BP-8',
  status: 'active',
  isSimulated: false,
  profile: 'batteries',
  scope: null,
  latest: null,
  url: 'https://example.invalid/p/100006071',
  upc: '00039800011329',
  imageUrl: null,
  specifications: {},
  packQuantity: 8,
  attributes: null,
  firstSeenAt: FIRST_SEEN,
  lastSeenAt: LAST_SEEN,
  detailsFetchedAt: null,
  isHandEntered: false,
  isFromOwnSite: false,
  history: [],
  ...overrides,
})

const names = (facts: ReturnType<typeof productFacts>): readonly string[] => facts.map(([name]) => name)
const valueOf = (facts: ReturnType<typeof productFacts>, name: string): string | undefined => facts.find(([fact]) => fact === name)?.[1]

describe('the facts of a product', () => {
  it('lists what identifies a collected product, when it was seen and whether its page was read', () => {
    const facts = productFacts(product())
    expect(names(facts)).toEqual(['Retailer', 'Item number', 'Brand', 'Model', 'Barcode (GTIN-14)', 'Pack quantity', 'First seen', 'Last seen', 'Product details fetched'])
    expect(valueOf(facts, 'Item number')).toBe('100006071')
    expect(valueOf(facts, 'First seen')).toBe(formatDateTime(FIRST_SEEN))
    expect(valueOf(facts, 'Last seen')).toBe(formatDateTime(LAST_SEEN))
    expect(valueOf(facts, 'Product details fetched')).toBe('Not yet')
    expect(valueOf(productFacts(product({ detailsFetchedAt: DETAILS_AT })), 'Product details fetched')).toBe(formatDateTime(DETAILS_AT))
  })

  it('says so when the retailer no longer lists the product, right after what identifies it', () => {
    const facts = productFacts(product({ status: 'delisted' }))
    expect(names(facts).slice(0, 4)).toEqual(['Retailer', 'Item number', 'Listing', 'Brand'])
    expect(valueOf(facts, 'Listing')).toBe('No longer listed: it was missing from the last two complete searches, and its price is no longer compared.')
    // The day it was last found stays on the panel.
    expect(valueOf(facts, 'Last seen')).toBe(formatDateTime(LAST_SEEN))
  })

  it('says nothing about the listing of a product that is still listed', () => {
    expect(names(productFacts(product()))).not.toContain('Listing')
  })

  it('never leaves a missing fact blank', () => {
    const facts = productFacts(product({ brand: null, model: null, upc: null, packQuantity: null }))
    expect(['Brand', 'Model', 'Barcode (GTIN-14)', 'Pack quantity'].map((name) => valueOf(facts, name))).toEqual(['Unknown', 'Unknown', 'Not known', 'Not known'])
  })

  it('gives a product typed into a price sheet dates without a time, and no line about a product page', () => {
    const facts = productFacts(product({ isHandEntered: true, retailerName: "Lowe's", externalId: 'SIM-0001' }))
    expect(names(facts)).not.toContain('Product details fetched')
    expect(valueOf(facts, 'First seen')).toBe(formatDate(FIRST_SEEN))
    expect(valueOf(facts, 'Last seen')).toBe(formatDate(LAST_SEEN))
  })

  it('ends with the rows of the specification table, as the retailer named them', () => {
    const facts = productFacts(product({ specifications: { 'Battery Size': 'AA', 'Number in Package': '8' } }))
    expect(facts.slice(-2)).toEqual([
      ['Battery Size', 'AA'],
      ['Number in Package', '8'],
    ])
  })
})
