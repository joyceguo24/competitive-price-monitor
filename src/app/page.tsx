import { connection } from 'next/server'
import { Suspense } from 'react'
import { PageHeader } from '@/components/page-header'
import { Callout } from '@/components/ui/callout'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadEnv } from '@/config/env'
import { callFacts } from './_pipeline/call-facts'
import { LatestResults, LatestResultsFallback } from './_pipeline/latest-results'
import { loadDashboardStatus } from './_pipeline/load-status'
import { PipelinePanel } from './_pipeline/pipeline-panel'

async function PipelineSection() {
  // The SQLite driver is synchronous, so without this the page would be
  // prerendered once at build time and show stale rows.
  await connection()
  const result = loadDashboardStatus()
  if (result.kind === 'setup_needed') return <SetupNeeded />
  if (result.kind === 'no_category') {
    return (
      <Callout tone="info">
        <p>There is no category to run yet. Run the setup to seed one, then reload.</p>
      </Callout>
    )
  }
  const results = (
    <Suspense fallback={<LatestResultsFallback />}>
      <LatestResults />
    </Suspense>
  )
  return <PipelinePanel initial={result.status} pollMs={DEFAULTS.dashboard.statusPollMs} calls={callFacts(loadEnv())} results={results} />
}

export default function PipelinePage() {
  return (
    <>
      <PageHeader
        title="Pipeline"
        description="One run collects prices from both retailers, matches the products, compares the prices and recommends changes."
      />
      <Suspense fallback={<LoadingNote label="Loading the pipeline…" />}>
        <PipelineSection />
      </Suspense>
    </>
  )
}
