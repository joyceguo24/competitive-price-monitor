import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadMatchList, type MatchFilters, type MatchList } from '@/db/queries/match-list'
import { readDatabase } from '../_lib/web-data'
import { MatchCard } from './match-card'
import { MatchTabs } from './match-tabs'
import { matchesHref, parseMatchFilters, type RawSearchParams } from './search-params'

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

function Narrowed({ filters }: Readonly<{ filters: MatchFilters }>) {
  if (filters.matchId === undefined && filters.productId === undefined) return null
  return (
    <p className="text-sm">
      Showing only {filters.matchId === undefined ? 'the pairs of one product' : 'one pair'}.{' '}
      <Link href={matchesHref({ view: filters.view })} className="underline underline-offset-4">
        Show the whole list
      </Link>
    </p>
  )
}

async function MatchesSection({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  await connection()
  const filters = parseMatchFilters(await searchParams)
  const list = readDatabase((tx) => loadMatchList(tx, filters, DEFAULTS.dashboard.matchListLimit))
  if (list === null) return <SetupNeeded />
  if (list.counts.all === 0) {
    return <EmptyState title="No matches yet" description="Matches appear here once a run has paired our products with the competitor's." step="Match" />
  }
  return (
    <div className="flex flex-col gap-4">
      {list.hasSimulated ? (
        <p role="note" className="rounded-md border border-dashed p-3 text-sm">
          Some of our products here are made-up development rows, marked Simulated. Matches with them show how matching behaves and say nothing about real prices.
        </p>
      ) : null}
      <MatchTabs current={filters.view} counts={list.counts} />
      <Narrowed filters={filters} />
      <p role="status" className="text-sm text-muted-foreground">
        {list.matching === 0 ? EMPTY_LIST_TEXT[filters.view] : countText(list)}
      </p>
      {list.rows.map((match) => (
        // Keyed by the pair alone: a refused decision reloads the list, and the reason must still be on the card afterwards.
        <MatchCard key={match.id} match={match} />
      ))}
    </div>
  )
}

export default function MatchesPage({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  return (
    <>
      <PageHeader title="Matches" description="Pairs of our products and the competitor's, with the evidence for each match and a review queue." />
      <Suspense fallback={<LoadingNote label="Loading matches" />}>
        <MatchesSection searchParams={searchParams} />
      </Suspense>
    </>
  )
}
