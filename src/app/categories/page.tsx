import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { PageHeader } from '@/components/page-header'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { type CategoryOverview, loadCategoryOverview } from '@/db/queries/category-overview'
import { readDatabase } from '../_lib/web-data'
import { ActiveToggle, PriorityForm } from './category-controls'

export const metadata: Metadata = { title: 'Categories' }

const SOURCE_LABELS = { api: 'Data API', import: 'Hand-entered file' } as const
const ROLE_LABELS = { self: 'Us', competitor: 'Competitor' } as const
const INDENT_REM = 1.25

function RetailerTable({ retailers }: Readonly<{ retailers: CategoryOverview['retailers'] }>) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-muted-foreground">
        <tr>
          <th className="py-1 font-normal">Retailer</th>
          <th className="py-1 font-normal">Role</th>
          <th className="py-1 font-normal">Prices come from</th>
          <th className="py-1 font-normal">Store</th>
        </tr>
      </thead>
      <tbody>
        {retailers.map((retailer) => (
          <tr key={retailer.id} className="border-t">
            <td className="py-1.5">{retailer.name}</td>
            <td className="py-1.5">{ROLE_LABELS[retailer.role]}</td>
            <td className="py-1.5">{SOURCE_LABELS[retailer.acquireMode]}</td>
            <td className="py-1.5">{retailer.storeId ?? 'Not set'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function CategoryTable({ overview }: Readonly<{ overview: CategoryOverview }>) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-muted-foreground">
        <tr>
          <th className="py-1 font-normal">Category</th>
          {overview.retailers.map((retailer) => (
            <th key={retailer.id} className="py-1 font-normal">
              {retailer.name} entry points
            </th>
          ))}
          <th className="py-1 font-normal">Priority</th>
          <th className="py-1 font-normal">Active</th>
        </tr>
      </thead>
      <tbody>
        {overview.categories.map((category) => (
          <tr key={category.id} className="border-t">
            <th
              scope="row"
              className={category.depth === 0 ? 'py-1.5 font-medium' : 'py-1.5 font-normal'}
              style={{ paddingLeft: `${category.depth * INDENT_REM}rem` }}
            >
              {category.name}
            </th>
            {category.entryCounts.map((count, position) => (
              <td key={overview.retailers[position].id} className="py-1.5 tabular-nums">
                {count}
              </td>
            ))}
            <td className="py-1.5">
              <PriorityForm id={category.id} name={category.name} priority={category.priority} />
            </td>
            <td className="py-1.5">
              <ActiveToggle id={category.id} name={category.name} isActive={category.isActive} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

async function CategoriesSection() {
  await connection()
  const overview = readDatabase(loadCategoryOverview)
  if (overview === null) return <SetupNeeded />
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="retailers-heading">
        <h2 id="retailers-heading" className="mb-2 text-lg font-medium">
          Retailers
        </h2>
        <RetailerTable retailers={overview.retailers} />
      </section>
      <section aria-labelledby="tree-heading">
        <h2 id="tree-heading" className="mb-2 text-lg font-medium">
          Category tree
        </h2>
        <CategoryTable overview={overview} />
        <p className="mt-3 text-xs text-muted-foreground">
          A lower priority number is collected first. An entry point is a search or file the Collect step reads for
          that category.
        </p>
      </section>
    </div>
  )
}

export default function CategoriesPage() {
  return (
    <>
      <PageHeader
        title="Categories"
        description="Which product categories the pipeline covers, in what order, and where each retailer's prices come from."
      />
      <Suspense fallback={<LoadingNote label="Loading categories" />}>
        <CategoriesSection />
      </Suspense>
    </>
  )
}
