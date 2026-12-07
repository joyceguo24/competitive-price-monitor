import Link from 'next/link'
import { connection } from 'next/server'
import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { loadMatchList } from '@/db/queries/match-list'
import { loadPricingRun, type PricingRun } from '@/db/queries/pricing-run'
import { formatDateTime } from '@/lib/format'
import { readDatabase } from '../_lib/web-data'
import { indexText, percentText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { compareHref } from '../compare/search-params'
import { matchesHref } from '../matches/search-params'
import { recommendationsHref } from '../recommendations/search-params'

type ResultProps = Readonly<{ href: string; label: string; value: string; isSimulated: boolean; children: ReactNode }>

/** The figures sit side by side in one frame, a hairline between them, as a row of a report. */
const STRIP = 'grid border-t border-l bg-card sm:grid-cols-2 xl:grid-cols-4'

/** One figure of the latest run, as a cell of the strip that leads to the page with the whole story. */
function Result({ href, label, value, isSimulated, children }: ResultProps) {
  return (
    <Link href={href} className="group flex flex-col gap-1 border-r border-b px-4 pt-3 pb-3.5 transition-colors hover:bg-muted">
      <span className="text-[0.6875rem] font-semibold tracking-[0.07em] text-muted-foreground uppercase group-hover:text-primary">{label}</span>
      <span className="flex flex-wrap items-center gap-x-2 text-[1.75rem] leading-tight tabular-nums">
        {value}
        {isSimulated ? <SimulatedBadge /> : null}
      </span>
      <span className="text-xs text-pretty text-muted-foreground">{children}</span>
    </Link>
  )
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

type ResultsProps = Readonly<{
  run: PricingRun
  toReview: number
  matchesSimulated: boolean
  /** The category's slug for the pages each figure leads to; undefined for the default category. */
  category: string | undefined
}>

function Results({ run, toReview, matchesSimulated, category }: ResultsProps) {
  const competitor = run.competitors[0]
  const strategy = run.strategies[0]
  const madeUp = run.simulatedProducts > 0
  const index = competitor?.population.price_index_bps ?? null
  return (
    <section aria-labelledby="latest-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="latest-heading" className="text-lg font-semibold">
          Latest results
        </h2>
        <p className="text-xs text-muted-foreground">
          Run {run.id}, prices as of {formatDateTime(run.asOf)}
        </p>
      </div>
      <div className={STRIP}>
        {competitor === undefined ? null : (
          <Result href={compareHref({ category })} label={`Price index against ${competitor.retailerName}`} value={index === null ? 'Not available' : indexText(index)} isSimulated={madeUp}>
            100 is parity; below 100 we are cheaper.
          </Result>
        )}
        {competitor === undefined ? null : (
          <Result href={compareHref({ category, view: 'cheaper' })} label="Where we are cheaper" value={competitor.population.win_rate_bps === null ? 'Not available' : percentText(competitor.population.win_rate_bps)} isSimulated={madeUp}>
            Cheaper on {competitor.population.cheaper} of the {plural(competitor.population.products, 'product', 'products')} compared.
          </Result>
        )}
        {strategy === undefined ? null : (
          <Result href={recommendationsHref({ category })} label={`Price changes under ${strategy.name}`} value={String(strategy.decrease + strategy.increase)} isSimulated>
            {plural(strategy.decrease, 'cut', 'cuts')} · {plural(strategy.increase, 'raise', 'raises')} · {plural(strategy.hold, 'hold', 'holds')}
          </Result>
        )}
        <Result href={matchesHref({ view: 'queue', category })} label="Pairs to review" value={String(toReview)} isSimulated={matchesSimulated}>
          {toReview === 0 ? 'Nothing is waiting for a person.' : 'Waiting for a person to approve or reject.'}
        </Result>
      </div>
    </section>
  )
}

type LatestResultsProps = Readonly<{
  /** The root category the page shows: its newest compared run, and its pairs waiting for a person. */
  categoryId: number
  /** Its slug for the pages the figures lead to; undefined for the default category. */
  category: string | undefined
}>

/** The figures of the category's newest compared run, read on every visit. Nothing before a run of it has compared prices. */
export async function LatestResults({ categoryId, category }: LatestResultsProps) {
  await connection()
  const data = readDatabase((tx) => ({ run: loadPricingRun(tx, undefined, categoryId), matches: loadMatchList(tx, { view: 'queue', categoryId }, 1) }))
  if (data === null || data.run === null) return null
  return <Results run={data.run} toReview={data.matches.counts.queue} matchesSimulated={data.matches.hasSimulated} category={category} />
}

export function LatestResultsFallback() {
  return (
    <div aria-hidden="true" className={STRIP}>
      <Skeleton className="h-28 border-r border-b" />
      <Skeleton className="h-28 border-r border-b" />
      <Skeleton className="hidden h-28 border-r border-b sm:block" />
      <Skeleton className="hidden h-28 border-r border-b sm:block" />
    </div>
  )
}
