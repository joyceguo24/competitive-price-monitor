import { afterEach, describe, expect, it } from 'vitest'
import { listRootCategories } from '@/db/queries/root-categories'
import { createCategoryRepository } from '@/db/repositories/categories'
import { seedDatabase } from '@/db/seed'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

describe('the root categories a page offers', () => {
  let database: TestDatabase | null = null
  const open = (selfRetailer: 'lowes' | 'fleetfarm'): TestDatabase => {
    database = createTestDatabase()
    seedDatabase(database.db, FIXED_NOW, { selfRetailer })
    return database
  }

  afterEach(() => {
    database?.destroy()
    database = null
  })

  it('offers batteries alone where Lowe’s prices are ours, so no page draws a switcher', () => {
    const { db } = open('lowes')
    expect(listRootCategories(db)).toEqual([{ id: expect.any(Number), slug: 'batteries', name: 'Batteries', profile: 'batteries' }])
  })

  it('offers Fleet Farm’s four roots in priority order, each with its profile, and no child category', () => {
    const { db } = open('fleetfarm')
    expect(listRootCategories(db).map((root) => [root.slug, root.name, root.profile])).toEqual([
      ['batteries', 'Batteries', 'batteries'],
      ['trash-bags', 'Trash bags', 'trash_bags'],
      ['light-bulbs', 'Light bulbs', 'light_bulbs'],
      ['power-tools', 'Power tools', 'power_tools'],
    ])
  })

  it('leaves out a root switched off, and orders a tie in priority by id', () => {
    const { db, sqlite } = open('fleetfarm')
    const categories = createCategoryRepository(db)
    const idOf = (slug: string): number => categories.findBySlug(slug)?.id ?? 0
    categories.setActive(idOf('trash-bags'), false, FIXED_NOW)
    categories.setPriority(idOf('power-tools'), 1, FIXED_NOW)
    expect(listRootCategories(db).map((root) => root.slug)).toEqual(['batteries', 'power-tools', 'light-bulbs'])
    // A profile the code does not know reads as batteries, as a database written before profiles holds nothing else.
    sqlite.prepare("update categories set matching_profile = 'garden_hoses' where slug = 'light-bulbs'").run()
    expect(listRootCategories(db).find((root) => root.slug === 'light-bulbs')?.profile).toBe('batteries')
  })
})
