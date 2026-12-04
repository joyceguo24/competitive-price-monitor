import { connection } from 'next/server'
import { Suspense } from 'react'
import { PageHeader } from '@/components/page-header'
import { Callout } from '@/components/ui/callout'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadEnv } from '@/config/env'
import { CategorySwitcher } from './_categories/category-switcher'
import { callFacts } from './_pipeline/call-facts'
import { LatestResults, LatestResultsFallback } from './_pipeline/latest-results'
import { loadPipelinePage } from './_pipeline/load-status'
import { PipelinePanel } from './_pipeline/pipeline-panel'
import { parsePipelineView, pipelineHref, type RawSearchParams } from './_pipeline/search-params'

async function PipelineSection({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  // The SQLite driver is synchronous, so without this the page would be
  // prerendered once at build time and show stale rows.
  await connection()
  const view = parsePipelineView(await searchParams)
  const result = loadPipelinePage(view.category)
  if (result.kind === 'setup_needed') return <SetupNeeded />
  if (result.kind === 'no_category') {
    return (
      <Callout tone="info">
        <p>There is no category to run yet. Run the setup to seed one, then reload.</p>
      </Callout>
    )
  }
  const { status, scope } = result
  const results = (
    <Suspense fallback={<LatestResultsFallback />}>
      <LatestResults categoryId={status.category.id} category={scope.param} />
    </Suspense>
  )
  return (
    <>
      <CategorySwitcher scope={scope} hrefOf={pipelineHref} />
      {/* Keyed by the category: another category's panel starts afresh, with no reading of the one before. */}
      <PipelinePanel
        key={status.category.slug}
        initial={status}
        pollMs={DEFAULTS.dashboard.statusPollMs}
        calls={callFacts(loadEnv(), scope.current?.profile ?? 'batteries')}
        results={results}
      />
    </>
  )
}

export default function PipelinePage({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  return (
    <>
      <PageHeader
        title="Pipeline"
        description="One run collects prices from both retailers, matches the products, compares the prices and recommends changes."
      />
      <Suspense fallback={<LoadingNote label="Loading the pipeline…" />}>
        <PipelineSection searchParams={searchParams} />
      </Suspense>
    </>
  )
}
