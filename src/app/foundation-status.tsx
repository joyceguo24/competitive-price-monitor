import { connection } from 'next/server'
import { DbError } from '@/db/errors'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createRetailerCategoryRepository } from '@/db/repositories/retailer-categories'
import { createRetailerRepository } from '@/db/repositories/retailers'
import { createStrategyConfigRepository } from '@/db/repositories/strategy-configs'
import { getWebDatabase } from '@/db/web-connection'

const SOURCE_LABELS = { api: 'Data API', import: 'Hand-entered file' } as const
const ROLE_LABELS = { self: 'Us', competitor: 'Competitor' } as const
const BPS_PER_PERCENT = 100

type FoundationData = Readonly<{
  retailers: readonly Readonly<{ id: number; name: string; role: string; source: string; store: string; entries: number }>[]
  categories: readonly Readonly<{ id: number; name: string; isChild: boolean }>[]
  strategies: readonly Readonly<{ id: number; name: string; floorPercent: number; maxChangePercent: number }>[]
}>

function loadFoundationData(): FoundationData {
  const { db } = getWebDatabase()
  const entryRepository = createRetailerCategoryRepository(db)
  return {
    retailers: createRetailerRepository(db)
      .findAll()
      .map((retailer) => ({
        id: retailer.id,
        name: retailer.name,
        role: ROLE_LABELS[retailer.role],
        source: SOURCE_LABELS[retailer.acquireMode],
        store: retailer.storeId ?? 'Not set',
        entries: entryRepository.findByRetailer(retailer.id).length,
      })),
    categories: createCategoryRepository(db)
      .findAll()
      .map((category) => ({ id: category.id, name: category.name, isChild: category.parentId !== null })),
    strategies: createStrategyConfigRepository(db)
      .findActive()
      .map((strategy) => ({
        id: strategy.id,
        name: strategy.name,
        floorPercent: strategy.params.floor_margin_bps / BPS_PER_PERCENT,
        maxChangePercent: strategy.params.max_change_bps / BPS_PER_PERCENT,
      })),
  }
}

/**
 * Returns null only when the database is missing or behind the code, which
 * `npm run setup` fixes. Any other failure (corrupt stored data, a bad
 * environment value) is rethrown for the error boundary: setup advice would
 * be wrong for it.
 */
function tryLoadFoundationData(): FoundationData | null {
  try {
    return loadFoundationData()
  } catch (error) {
    if (error instanceof DbError && error.code === 'schema_mismatch') return null
    throw error
  }
}

export async function FoundationStatus() {
  // The SQLite driver is synchronous, so without this the page would be
  // prerendered once at build time and show stale rows.
  await connection()
  const data = tryLoadFoundationData()
  if (data === null) {
    return (
      <p role="alert" className="rounded-md border border-destructive/40 p-4 text-sm">
        The database is not set up. Run <code className="font-mono">npm run setup</code> and reload.
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="retailers-heading">
        <h2 id="retailers-heading" className="mb-2 text-lg font-medium">
          Retailers
        </h2>
        <table className="w-full text-left text-sm">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 font-normal">Name</th>
              <th className="py-1 font-normal">Role</th>
              <th className="py-1 font-normal">Source</th>
              <th className="py-1 font-normal">Store</th>
              <th className="py-1 font-normal">Entry points</th>
            </tr>
          </thead>
          <tbody>
            {data.retailers.map((retailer) => (
              <tr key={retailer.id} className="border-t">
                <td className="py-1.5">{retailer.name}</td>
                <td className="py-1.5">{retailer.role}</td>
                <td className="py-1.5">{retailer.source}</td>
                <td className="py-1.5">{retailer.store}</td>
                <td className="py-1.5 tabular-nums">{retailer.entries}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section aria-labelledby="categories-heading">
        <h2 id="categories-heading" className="mb-2 text-lg font-medium">
          Categories
        </h2>
        <ul className="text-sm">
          {data.categories.map((category) => (
            <li key={category.id} className={category.isChild ? 'pl-4 text-muted-foreground' : 'font-medium'}>
              {category.name}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="strategies-heading">
        <h2 id="strategies-heading" className="mb-2 text-lg font-medium">
          Pricing strategies
        </h2>
        <ul className="text-sm">
          {data.strategies.map((strategy) => (
            <li key={strategy.id}>
              {strategy.name}: {strategy.floorPercent}% margin floor, at most {strategy.maxChangePercent}% change per
              run
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
