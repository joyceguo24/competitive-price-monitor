import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Callout } from '@/components/ui/callout'
import { cardClass } from '@/components/ui/card'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import type { MatchList } from '@/db/queries/match-list'
import { cn } from '@/lib/utils'
import { CategorySwitcher } from '../_categories/category-switcher'
import { readDatabase } from '../_lib/web-data'
import { pipelineHref } from '../_pipeline/search-params'
import { SimulatedNote } from '../_pricing/simulated'
import { loadMatchesPage } from './load'
import { MatchCard } from './match-card'
import { MatchTabs } from './match-tabs'
import { DEFAULT_VIEW, type MatchAddress, matchesHref, parseMatchFilters, type RawSearchParams } from './search-params'

export const metadata: Metadata = { title: 'Matches' }

const EMPTY_LIST_TEXT = {
  queue: 'Nothing is waiting for review.',
  audit: 'Every pair that was settled without a person has been checked.',
  all: 'No pair matches.',
} as const

function countText(list: MatchList): string {
  const noun = list.matching === 1 ? 'pair' : 'pairs'
  return list.matching === list.rows.length ? `${list.matching} ${noun}` : `Showing the first ${list.rows.length} of ${list.matching} ${noun}. Deciding a pair brings the next one up.`
}

function Narrowed({ filters }: Readonly<{ filters: MatchAddress }>) {
  if (filters.matchId === undefined && filters.productId === undefined) return null
  return (
    <Callout tone="info">
      <p>
        Showing only {filters.matchId === undefined ? 'the pairs of one product' : 'one pair'}. <Link href={matchesHref({ view: filters.view, category: filters.category })}>Show the whole list</Link>
      </p>
    </Callout>
  )
}

/** A list that has been worked through: said plainly, rather than an empty space. */
function AllDone() {
  return (
    <div className={cn(cardClass, 'border-l-[3px] border-l-success px-4 py-4')}>
      <p className="text-sm text-muted-foreground">Open another list above to look at the pairs that are settled.</p>
    </div>
  )
}

function MatchesList({ list, filters }: Readonly<{ list: MatchList; filters: MatchAddress }>) {
  // A pair the address names is shown even when the category has none, which happens when its own category is not on offer.
  if (list.counts.all === 0 && list.matching === 0) {
    return <EmptyState title="No matches yet" description="Matches appear here once a run has paired our products with the competitor's." step="Match" pipelineHref={pipelineHref(filters.category)} />
  }
  return (
    <div className="flex flex-col gap-4">
      {list.hasSimulated ? (
        <SimulatedNote>Some of our products here are made-up development rows, marked Simulated. Matches with them show how matching behaves and say nothing about real prices.</SimulatedNote>
      ) : null}
      <MatchTabs current={filters.view} counts={list.counts} category={filters.category} />
      <Narrowed filters={filters} />
      <p role="status" className="text-sm font-medium">
        {list.matching === 0 ? EMPTY_LIST_TEXT[filters.view] : countText(list)}
      </p>
      {list.matching === 0 && filters.view !== 'all' ? <AllDone /> : null}
      {list.rows.map((match) => (
        // Keyed by the pair alone: a refused decision reloads the list, and the reason must still be on the card afterwards.
        <MatchCard key={match.id} match={match} category={filters.category} />
      ))}
    </div>
  )
}

async function MatchesSection({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  await connection()
  const address = parseMatchFilters(await searchParams)
  const data = readDatabase((tx) => loadMatchesPage(tx, address))
  if (data === null) return <SetupNeeded />
  return (
    <>
      <CategorySwitcher scope={data.scope} hrefOf={(category) => matchesHref({ view: DEFAULT_VIEW, category })} />
      <MatchesList list={data.list} filters={data.shown} />
    </>
  )
}

export default function MatchesPage({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  return (
    <>
      <PageHeader title="Matches" description="Pairs of our products and the competitor's, with the evidence for each match and a review queue." />
      <Suspense fallback={<LoadingNote label="Loading matches…" />}>
        <MatchesSection searchParams={searchParams} />
      </Suspense>
    </>
  )
}
