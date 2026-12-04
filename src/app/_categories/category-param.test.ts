import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { RootCategory } from '@/db/queries/root-categories'
import { categoryParamOf, categoryParamSchema, categorySlugSchema, scopeAt, scopeOf } from './category-param'

const BATTERIES: RootCategory = { id: 1, slug: 'batteries', name: 'Batteries', profile: 'batteries' }
const BAGS: RootCategory = { id: 9, slug: 'trash-bags', name: 'Trash bags', profile: 'trash_bags' }
const BULBS: RootCategory = { id: 10, slug: 'light-bulbs', name: 'Light bulbs', profile: 'light_bulbs' }
const ROOTS = [BATTERIES, BAGS, BULBS] as const

const read = (raw: unknown): string | undefined => z.object({ category: categoryParamSchema }).parse({ category: raw }).category

describe('the category in an address', () => {
  it('reads a slug, taking the first of several', () => {
    expect(read('trash-bags')).toBe('trash-bags')
    expect(read(['light-bulbs', 'trash-bags'])).toBe('light-bulbs')
    expect(read(undefined)).toBeUndefined()
  })

  it.each([['Trash Bags'], ['trash_bags'], ['-bags'], ['bags-'], ['a--b'], [''], ['x'.repeat(65)], ["batteries' or '1'='1"], ['<script>'], [42]])(
    'ignores a value that is not a slug, never passing it on: %j',
    (raw) => {
      expect(read(raw)).toBeUndefined()
    },
  )

  it('validates a slug on its own, as the form and the status endpoint do', () => {
    expect(categorySlugSchema.safeParse('power-tools').success).toBe(true)
    expect(categorySlugSchema.safeParse('Not Valid').success).toBe(false)
  })
})

describe('which category a page shows', () => {
  it('shows the one the address names, and carries its slug in the page’s own addresses', () => {
    expect(scopeOf(ROOTS, 'trash-bags')).toEqual({ categories: ROOTS, current: BAGS, param: 'trash-bags' })
  })

  it('falls back to the first category, and carries nothing for it, as every default is left out', () => {
    expect(scopeOf(ROOTS, undefined)).toEqual({ categories: ROOTS, current: BATTERIES, param: undefined })
    expect(scopeOf(ROOTS, 'no-such')).toMatchObject({ current: BATTERIES, param: undefined })
    // Named outright, the default is still left out of the page's addresses.
    expect(scopeOf(ROOTS, 'batteries')).toMatchObject({ current: BATTERIES, param: undefined })
  })

  it('shows none when no category is on offer', () => {
    expect(scopeOf([], 'batteries')).toEqual({ categories: [], current: null, param: undefined })
  })

  it('moves to the category of a run or product the address names, when that category is on offer', () => {
    const asked = scopeOf(ROOTS, 'light-bulbs')
    expect(scopeAt(asked, BAGS.id)).toEqual({ categories: ROOTS, current: BAGS, param: 'trash-bags' })
    expect(scopeAt(asked, BATTERIES.id)).toMatchObject({ current: BATTERIES, param: undefined })
    // A category switched off, or none known: the address's category stands.
    expect(scopeAt(asked, 999)).toBe(asked)
    expect(scopeAt(asked, null)).toBe(asked)
  })

  it('writes the parameter of any category: nothing for the default or none', () => {
    expect(categoryParamOf(ROOTS, BULBS)).toBe('light-bulbs')
    expect(categoryParamOf(ROOTS, BATTERIES)).toBeUndefined()
    expect(categoryParamOf(ROOTS, null)).toBeUndefined()
  })
})
