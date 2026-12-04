import { ArrowRight } from 'lucide-react'
import Link from 'next/link'
import { connection } from 'next/server'
import type { ReactNode } from 'react'
import { cardClass } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { loadMatchList } from '@/db/queries/match-list'
import { loadPricingRun, type PricingRun } from '@/db/queries/pricing-run'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { readDatabase } from '../_lib/web-data'
import { indexText, percentText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'

type ResultProps = Readonly<{ href: string; label: string; value: string; isSimulated: boolean; children: ReactNode }>

/** One figure of the latest run, as a card that leads to the page with the whole story. */
function Result({ href, label, value, isSimulated, children }: ResultProps) {
  return (
    <Link href={href} className={cn(cardClass, 'group flex flex-col gap-1 p-4 transition-[border-color,box-shadow] hover:border-primary/40 hover:shadow-sm')}>
      <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
        {label}
        <ArrowRight aria-hidden="true" className="size-3.5 transition-transform group-hover:translate-x-0.5" />
      </span>
      <span className="flex flex-wrap items-center gap-x-1 text-2xl font-semibold tabular-nums">
        {value}
        {isSimulated ? <SimulatedBadge className="ml-1" /> : null}
      </span>
      <span className="text-xs text-pretty text-muted-foreground">{children}</span>
    </Link>
  )
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

function Results({ run, toReview, matchesSimulated }: Readonly<{ run: PricingRun; toReview: number; matchesSimulated: boolean }>) {
  const competitor = run.competitors[0]
  const strategy = run.strategies[0]
  const madeUp = run.simulatedProducts > 0
  const index = competitor?.population.price_index_bps ?? null
  return (
    <section aria-labelledby="latest-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="latest-heading" className="text-base font-semibold">
          Latest results
        </h2>
        <p className="text-xs text-muted-foreground">
          Run {run.id}, prices as of {formatDateTime(run.asOf)}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {competitor === undefined ? null : (
          <Result href="/compare" label={`Price index against ${competitor.retailerName}`} value={index === null ? 'Not available' : indexText(index)} isSimulated={madeUp}>
            100 is parity; below 100 we are cheaper.
          </Result>
        )}
        {competitor === undefined ? null : (
          <Result href="/compare?view=cheaper" label="Where we are cheaper" value={competitor.population.win_rate_bps === null ? 'Not available' : percentText(competitor.population.win_rate_bps)} isSimulated={madeUp}>
            Cheaper on {competitor.population.cheaper} of the {plural(competitor.population.products, 'product', 'products')} compared.
          </Result>
        )}
        {strategy === undefined ? null : (
          <Result href="/recommendations" label={`Price changes under ${strategy.name}`} value={String(strategy.decrease + strategy.increase)} isSimulated>
            {plural(strategy.decrease, 'cut', 'cuts')} · {plural(strategy.increase, 'raise', 'raises')} · {plural(strategy.hold, 'hold', 'holds')}
          </Result>
        )}
        <Result href="/matches" label="Pairs to review" value={String(toReview)} isSimulated={matchesSimulated}>
          {toReview === 0 ? 'Nothing is waiting for a person.' : 'Waiting for a person to approve or reject.'}
        </Result>
      </div>
    </section>
  )
}

/** The figures of the newest compared run, read on every visit. Nothing before a run has compared prices. */
export async function LatestResults() {
  await connection()
  const data = readDatabase((tx) => ({ run: loadPricingRun(tx), matches: loadMatchList(tx, { view: 'queue' }, 1) }))
  if (data === null || data.run === null) return null
  return <Results run={data.run} toReview={data.matches.counts.queue} matchesSimulated={data.matches.hasSimulated} />
}

export function LatestResultsFallback() {
  return (
    <div aria-hidden="true" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Skeleton className="h-28 rounded-xl" />
      <Skeleton className="h-28 rounded-xl" />
      <Skeleton className="hidden h-28 rounded-xl sm:block" />
      <Skeleton className="hidden h-28 rounded-xl sm:block" />
    </div>
  )
}
