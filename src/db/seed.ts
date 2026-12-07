import type { SelfRetailer } from '@/config/env'
import {
  COMPETITOR_RETAILER_SLUG,
  HOME_DEPOT_STORE_FOR,
  LOWES_SLUG,
  SEED_RETAILER_CATEGORIES,
  SEED_STRATEGIES,
  type SeedRetailer,
  seedCategoriesFor,
  seedRetailersFor,
} from '@/config/seed-data'
import { type Db, type Executor, writeTransaction } from './connection'
import { DbError } from './errors'
import { createCategoryRepository } from './repositories/categories'
import { createPriceObservationRepository } from './repositories/price-observations'
import { createProductRepository } from './repositories/products'
import { createRetailerCategoryRepository } from './repositories/retailer-categories'
import { createRetailerRepository } from './repositories/retailers'
import { createStrategyConfigRepository } from './repositories/strategy-configs'

export type SeedSummary = Readonly<{
  inserted: number
  updated: number
  unchanged: number
}>

type Outcome = keyof SeedSummary

const tally = (outcomes: readonly Outcome[]): SeedSummary =>
  Object.freeze({
    inserted: outcomes.filter((outcome) => outcome === 'inserted').length,
    updated: outcomes.filter((outcome) => outcome === 'updated').length,
    unchanged: outcomes.filter((outcome) => outcome === 'unchanged').length,
  })

/**
 * In Phase 0 the seed file is the only place entry points and default
 * strategies are edited, so a row that is no longer listed there is retired.
 * Otherwise a replaced Home Depot query would keep running and keep spending
 * the monthly API budget.
 */
function retireRemovedRows(tx: Executor, seeded: readonly SeedRetailer[]): readonly Outcome[] {
  const retailerRepository = createRetailerRepository(tx)
  const entryRepository = createRetailerCategoryRepository(tx)
  const retiredEntries = seeded.map((seed) => {
    const retailer = retailerRepository.findBySlug(seed.slug)
    const kept = SEED_RETAILER_CATEGORIES.filter((entry) => entry.retailerSlug === seed.slug).map(
      (entry) => entry.entryUrl,
    )
    return retailer === null ? 0 : entryRepository.deactivateExcept(retailer.id, kept)
  }).reduce((total, count) => total + count, 0)
  const retiredStrategies = createStrategyConfigRepository(tx).retireDefaultsExcept(
    SEED_STRATEGIES.map((strategy) => strategy.name),
  )
  return Array.from({ length: retiredEntries + retiredStrategies }, () => 'updated' as const)
}

function seedRetailerCategories(tx: Executor, seeded: readonly SeedRetailer[], self: SelfRetailer): readonly Outcome[] {
  const retailerRepository = createRetailerRepository(tx)
  const categoryRepository = createCategoryRepository(tx)
  const entryRepository = createRetailerCategoryRepository(tx)
  const slugs: ReadonlySet<string> = new Set(seeded.map((retailer) => retailer.slug))
  // A category that is not seeded for whose prices are ours (Lowe's: batteries alone) gets no entry either.
  const categorySlugs: ReadonlySet<string> = new Set(seedCategoriesFor(self).map((category) => category.slug))
  return SEED_RETAILER_CATEGORIES.filter((entry) => slugs.has(entry.retailerSlug) && categorySlugs.has(entry.categorySlug)).map((entry) => {
    const retailer = retailerRepository.findBySlug(entry.retailerSlug)
    const category = categoryRepository.findBySlug(entry.categorySlug)
    if (retailer === null || category === null) {
      throw new DbError('not_found', `Seed entry "${entry.label}" refers to a missing retailer or category`)
    }
    return entryRepository.upsert({
      retailerId: retailer.id,
      categoryId: category.id,
      entryUrl: entry.entryUrl,
      label: entry.label,
      isActive: true,
    }).outcome
  })
}

export type SeedOptions = Readonly<{
  /** The Lowe's store the hand-entered prices come from (`LOWES_STORE_NUMBER`). */
  lowesStoreNumber?: string
  /**
   * Whose prices are ours (`SELF_RETAILER`). The command passes the setting,
   * which defaults to Fleet Farm; left out here, it is Lowe's, which the
   * databases and tests built before decision 21 hold.
   */
  selfRetailer?: SelfRetailer
  /** A Home Depot store to pin in place of the one in our retailer's market (`HOMEDEPOT_STORE_ID`, `HOMEDEPOT_STORE_ZIP`). */
  homeDepotStore?: Readonly<{ id: string; zip: string }>
}>

type Place = Readonly<{ storeId: string | null; storeZip: string | null }>

/**
 * Where a retailer's prices are read. The Lowe's store is named on this
 * computer, since it is whichever store the prices are typed from. The Home
 * Depot store is the one in our retailer's market unless one is pinned.
 */
function placeOf(retailer: SeedRetailer, self: SelfRetailer, options: SeedOptions): Place {
  if (retailer.slug === LOWES_SLUG) return { storeId: options.lowesStoreNumber ?? retailer.storeId, storeZip: retailer.storeZip }
  if (retailer.slug !== COMPETITOR_RETAILER_SLUG) return { storeId: retailer.storeId, storeZip: retailer.storeZip }
  const store = options.homeDepotStore ?? HOME_DEPOT_STORE_FOR[self]
  return { storeId: store.id, storeZip: store.zip }
}

/**
 * A database holds one store's prices for a competitor: a product's history
 * is not kept per store, so prices of a second store would read as changes of
 * the first's. Pinning another store over prices on file is refused.
 */
function refuseStoreChange(tx: Executor, retailer: SeedRetailer, place: Place): void {
  const existing = createRetailerRepository(tx).findBySlug(retailer.slug)
  if (existing === null || place.storeId === null || existing.storeId === place.storeId) return
  const onFile = createPriceObservationRepository(tx).findOtherStore(existing.id, place.storeId)
  if (onFile === null) return
  throw new DbError('other_store', `This database holds ${existing.name} prices for store ${onFile}. Use a separate database (DATABASE_PATH) for store ${place.storeId}`)
}

/**
 * One retailer's prices are "ours" in a database. Another one already in it
 * that holds no product is switched off; one that holds products stops the
 * seed, since the two would be read as one retailer's prices.
 */
function setAsideOtherSelf(tx: Executor, ours: SeedRetailer, now: number): readonly Outcome[] {
  const retailers = createRetailerRepository(tx)
  const others = retailers.findAll().filter((retailer) => retailer.role === 'self' && retailer.slug !== ours.slug)
  const holding = others.find((retailer) => createProductRepository(tx).countByRetailer(retailer.id) > 0)
  if (holding !== undefined) {
    throw new DbError(
      'other_self_retailer',
      `This database holds ${holding.name} prices as ours. Use a separate database (DATABASE_PATH) for ${ours.name}, or set SELF_RETAILER=${holding.slug}`,
    )
  }
  const active = others.filter((retailer) => retailer.isActive)
  active.forEach((retailer) => retailers.deactivate(retailer.id, now))
  return active.map(() => 'updated' as const)
}

/**
 * Loads the reference data in one transaction. Running it again with the same
 * seed data changes no row, including no timestamp.
 */
export function seedDatabase(db: Db, now: number = Date.now(), options: SeedOptions = {}): SeedSummary {
  const self = options.selfRetailer ?? 'lowes'
  const seeded = seedRetailersFor(self)
  return writeTransaction(db, (tx) => {
    const retailerRepository = createRetailerRepository(tx)
    const categoryRepository = createCategoryRepository(tx)
    const strategyRepository = createStrategyConfigRepository(tx)
    const [ours] = seeded
    const outcomes: readonly Outcome[] = [
      ...(ours === undefined ? [] : setAsideOtherSelf(tx, ours, now)),
      ...seeded.map((retailer) => {
        const place = placeOf(retailer, self, options)
        if (retailer.slug === COMPETITOR_RETAILER_SLUG) refuseStoreChange(tx, retailer, place)
        return retailerRepository.upsertBySlug(
          { ...retailer, allowedHosts: [...retailer.allowedHosts], pacing: retailer.pacing === null ? null : { ...retailer.pacing }, ...place },
          now,
        ).outcome
      }),
      ...seedCategoriesFor(self).map((category) => categoryRepository.upsertBySlug({ ...category, isActive: true }, now).outcome),
      ...seedRetailerCategories(tx, seeded, self),
      ...SEED_STRATEGIES.map((strategy) => strategyRepository.ensureVersion(strategy, now).outcome),
      ...retireRemovedRows(tx, seeded),
    ]
    return tally(outcomes)
  })
}
