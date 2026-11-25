import {
  BATTERIES_MATCHING_PROFILE,
  SELF_RETAILER_SLUG,
  SEED_CATEGORIES,
  SEED_RETAILER_CATEGORIES,
  SEED_RETAILERS,
  SEED_STRATEGIES,
} from '@/config/seed-data'
import { type Db, type Executor, writeTransaction } from './connection'
import { DbError } from './errors'
import { createCategoryRepository } from './repositories/categories'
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
function retireRemovedRows(tx: Executor): readonly Outcome[] {
  const retailerRepository = createRetailerRepository(tx)
  const entryRepository = createRetailerCategoryRepository(tx)
  const retiredEntries = SEED_RETAILERS.map((seed) => {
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

function seedRetailerCategories(tx: Executor): readonly Outcome[] {
  const retailerRepository = createRetailerRepository(tx)
  const categoryRepository = createCategoryRepository(tx)
  const entryRepository = createRetailerCategoryRepository(tx)
  return SEED_RETAILER_CATEGORIES.map((entry) => {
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
}>

/** Our own store is named on this computer, not in the seed data: it is whichever store the prices are read at. */
const storeOf = (retailer: (typeof SEED_RETAILERS)[number], options: SeedOptions): string | null =>
  retailer.slug === SELF_RETAILER_SLUG ? (options.lowesStoreNumber ?? retailer.storeId) : retailer.storeId

/**
 * Loads the reference data in one transaction. Running it again with the same
 * seed data changes no row, including no timestamp.
 */
export function seedDatabase(db: Db, now: number = Date.now(), options: SeedOptions = {}): SeedSummary {
  return writeTransaction(db, (tx) => {
    const retailerRepository = createRetailerRepository(tx)
    const categoryRepository = createCategoryRepository(tx)
    const strategyRepository = createStrategyConfigRepository(tx)
    const outcomes: readonly Outcome[] = [
      ...SEED_RETAILERS.map(
        (retailer) =>
          retailerRepository.upsertBySlug({ ...retailer, allowedHosts: [...retailer.allowedHosts], storeId: storeOf(retailer, options) }, now)
            .outcome,
      ),
      ...SEED_CATEGORIES.map(
        (category) =>
          categoryRepository.upsertBySlug(
            { ...category, matchingProfile: BATTERIES_MATCHING_PROFILE, isActive: true },
            now,
          ).outcome,
      ),
      ...seedRetailerCategories(tx),
      ...SEED_STRATEGIES.map((strategy) => strategyRepository.ensureVersion(strategy, now).outcome),
      ...retireRemovedRows(tx),
    ]
    return tally(outcomes)
  })
}
