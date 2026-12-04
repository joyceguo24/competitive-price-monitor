import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Callout } from '@/components/ui/callout'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { CategorySwitcher } from '../_categories/category-switcher'
import { readDatabase } from '../_lib/web-data'
import { pipelineHref } from '../_pipeline/search-params'
import { Comparison } from './comparison-section'
import { compareDescription, groupNoun } from './group-words'
import { loadComparePage, shownProfile } from './load'
import { compareHref, parseCompareView, type RawSearchParams } from './search-params'

export const metadata: Metadata = { title: 'Compare' }

type PageProps = Readonly<{ searchParams: Promise<RawSearchParams> }>

/** The batteries' description: drawn at once with the header, and kept unless the page shows another category. */
const BATTERY_DESCRIPTION = compareDescription(groupNoun('batteries'))

/** The description names what the overview groups by: sizes for batteries, groups for another category. */
async function CompareDescription({ searchParams }: PageProps) {
  await connection()
  const view = parseCompareView(await searchParams)
  const profile = readDatabase((tx) => shownProfile(tx, view))
  return profile === null ? BATTERY_DESCRIPTION : compareDescription(groupNoun(profile))
}

function NotCompared({ runId, category }: Readonly<{ runId: number | undefined; category: string | undefined }>) {
  return (
    <div className="flex flex-col gap-4">
      {runId === undefined ? null : (
        <Callout tone="warning">
          <p>
            Run {runId} has not been compared. <Link href={compareHref({ category })}>Show the newest compared run</Link>
          </p>
        </Callout>
      )}
      <EmptyState title="No comparisons yet" description="Price gaps appear here once a run has compared matched products." step="Compare" pipelineHref={pipelineHref(category)} />
    </div>
  )
}

async function CompareSection({ searchParams }: PageProps) {
  await connection()
  const view = parseCompareView(await searchParams)
  const page = readDatabase((tx) => loadComparePage(tx, view))
  if (page === null) return <SetupNeeded />
  return (
    <>
      <CategorySwitcher scope={page.scope} hrefOf={(category) => compareHref({ category })} />
      {page.kind === 'compared' ? <Comparison page={page} /> : <NotCompared runId={view.runId} category={page.scope.param} />}
    </>
  )
}

export default function ComparePage({ searchParams }: PageProps) {
  const description = (
    <Suspense fallback={BATTERY_DESCRIPTION}>
      <CompareDescription searchParams={searchParams} />
    </Suspense>
  )
  return (
    <>
      <PageHeader title="Compare" description={description} />
      <Suspense fallback={<LoadingNote label="Loading the comparison…" />}>
        <CompareSection searchParams={searchParams} />
      </Suspense>
    </>
  )
}
