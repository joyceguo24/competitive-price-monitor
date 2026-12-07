import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Card, CardHeader } from '@/components/ui/card'
import { RowHeader, rowClass, tableClass, Td, Th, theadClass } from '@/components/ui/data-table'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { type CategoryOverview, loadCategoryOverview } from '@/db/queries/category-overview'
import { cn } from '@/lib/utils'
import { readDatabase } from '../_lib/web-data'
import { ActiveToggle, PriorityForm } from './category-controls'

export const metadata: Metadata = { title: 'Categories' }

const SOURCE_LABELS = { api: 'Data API', import: 'Hand-entered file', direct: 'Its own website' } as const
const ROLE_LABELS = { self: 'Us', competitor: 'Competitor' } as const
/** The first column starts where its heading does; each level below the top is indented by as much again. */
const BASE_INDENT_REM = 1.25
const INDENT_REM = 1.25

function RetailerTable({ retailers }: Readonly<{ retailers: CategoryOverview['retailers'] }>) {
  return (
    <div className="overflow-x-auto">
      <table className={tableClass}>
        <thead className={theadClass}>
          <tr>
            <Th scope="col">Retailer</Th>
            <Th scope="col">Role</Th>
            <Th scope="col">Prices come from</Th>
            <Th scope="col">Store</Th>
          </tr>
        </thead>
        <tbody>
          {retailers.map((retailer) => (
            <tr key={retailer.id} className={rowClass}>
              <RowHeader className="font-medium">{retailer.name}</RowHeader>
              <Td>
                <Badge tone={retailer.role === 'self' ? 'accent' : 'outline'}>{ROLE_LABELS[retailer.role]}</Badge>
              </Td>
              <Td>{SOURCE_LABELS[retailer.acquireMode]}</Td>
              <Td className="tabular-nums">
                {/* A site read directly gives its online price and names no store: nothing is missing. */}
                {retailer.storeId ?? (retailer.acquireMode === 'direct' ? <span className="text-muted-foreground">Online price</span> : <span className="text-warning-text">Not set</span>)}
              </Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function CategoryTable({ overview }: Readonly<{ overview: CategoryOverview }>) {
  return (
    <div className="overflow-x-auto">
      <table className={tableClass}>
        <thead className={theadClass}>
          <tr>
            <Th scope="col">Category</Th>
            {overview.retailers.map((retailer) => (
              <Th key={retailer.id} scope="col" className="text-right whitespace-normal">
                {retailer.name} entry points
              </Th>
            ))}
            <Th scope="col">Priority</Th>
            <Th scope="col">Active</Th>
          </tr>
        </thead>
        <tbody>
          {overview.categories.map((category) => (
            <tr key={category.id} className={cn(rowClass, !category.isActive && 'text-muted-foreground')}>
              <th scope="row" className={cn('py-2.5 pr-3 text-left align-middle', category.depth === 0 ? 'font-semibold' : 'font-normal')} style={{ paddingLeft: `${BASE_INDENT_REM + category.depth * INDENT_REM}rem` }}>
                {category.name}
              </th>
              {category.entryCounts.map((count, position) => (
                <Td key={overview.retailers[position].id} className="text-right align-middle tabular-nums">
                  {count}
                </Td>
              ))}
              <Td className="align-middle">
                <PriorityForm id={category.id} name={category.name} priority={category.priority} />
              </Td>
              <Td className="align-middle">
                <ActiveToggle id={category.id} name={category.name} isActive={category.isActive} />
              </Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

async function CategoriesSection() {
  await connection()
  const overview = readDatabase(loadCategoryOverview)
  if (overview === null) return <SetupNeeded />
  return (
    <div className="flex flex-col gap-6">
      <Card as="section" aria-labelledby="retailers-heading">
        <CardHeader title="Retailers" titleId="retailers-heading" description="Who is compared with whom, and where each retailer's prices come from." />
        <RetailerTable retailers={overview.retailers} />
      </Card>
      <Card as="section" aria-labelledby="tree-heading">
        <CardHeader
          title="Category tree"
          titleId="tree-heading"
          description="A lower priority number is collected first. An entry point is a search or file the Collect step reads for that category."
        />
        <CategoryTable overview={overview} />
      </Card>
    </div>
  )
}

export default function CategoriesPage() {
  return (
    <>
      <PageHeader title="Categories" description="Which product categories the pipeline covers, in what order, and where each retailer's prices come from." />
      <Suspense fallback={<LoadingNote label="Loading categories…" />}>
        <CategoriesSection />
      </Suspense>
    </>
  )
}
