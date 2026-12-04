import { Download } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { buttonVariants } from '@/components/ui/button'
import { Callout } from '@/components/ui/callout'
import { withSidePanel } from '@/components/ui/panel-layout'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import type { Executor } from '@/db/connection'
import { loadPricingRun, type PricingRun, type StrategyFigures } from '@/db/queries/pricing-run'
import { loadRecommendationDetail, loadRecommendationList, type RecommendationDetail, type RecommendationList } from '@/db/queries/recommendation-list'
import { cn } from '@/lib/utils'
import { readDatabase } from '../_lib/web-data'
import { Pagination } from '../_pricing/pagination'
import { RunLine } from '../_pricing/run-line'
import { SimulatedNote, simulatedShareText } from '../_pricing/simulated'
import { SORT_LABELS } from './labels'
import { RecommendationDetailPanel } from './recommendation-detail'
import { RecommendationTable } from './recommendation-table'
import { RecommendationViews } from './recommendation-views'
import { exportHref, parseRecommendationsView, recommendationsHref, type RawSearchParams, type RecommendationsView } from './search-params'
import { StrategySelector } from './strategy-selector'

export const metadata: Metadata = { title: 'Recommendations' }

type Priced = Readonly<{ run: PricingRun; strategy: StrategyFigures; list: RecommendationList; open: RecommendationDetail | null }>
type Loaded = Readonly<{ kind: 'no_run' }> | Readonly<{ kind: 'not_priced'; run: PricingRun }> | (Readonly<{ kind: 'priced' }> & Priced)

function load(tx: Executor, view: RecommendationsView): Loaded {
  const run = loadPricingRun(tx, view.runId)
  if (run === null) return { kind: 'no_run' }
  // The strategy asked for, or the run's first: an address may name one the run was not priced under.
  const strategy = run.strategies.find((figures) => figures.strategy_config_id === view.strategyId) ?? run.strategies[0]
  if (strategy === undefined) return { kind: 'not_priced', run }
  const strategyConfigId = strategy.strategy_config_id
  const list = loadRecommendationList(tx, { runId: run.id, strategyConfigId, view: view.view, sort: view.sort, page: view.page }, DEFAULTS.dashboard.recommendationPageSize)
  const opened = view.openId === undefined ? null : loadRecommendationDetail(tx, view.openId)
  // A row of another run or strategy is not opened here: the address was typed or is out of date.
  const isShown = opened !== null && opened.recommendation.runId === run.id && opened.recommendation.strategyConfigId === strategyConfigId
  return { kind: 'priced', run, strategy, list, open: isShown ? opened : null }
}

function countText(list: RecommendationList): string {
  const noun = list.matching === 1 ? 'product' : 'products'
  return list.pageCount === 1 ? `${list.matching} ${noun}` : `${list.matching} ${noun}, ${list.rows.length} on this page`
}

function Simulated({ run, strategy }: Readonly<{ run: PricingRun; strategy: StrategyFigures }>) {
  return (
    <SimulatedNote>
      Costs and weekly units are simulated, so every margin, margin floor and weekly figure on this page is illustrative.
      {run.simulatedProducts > 0
        ? ` Our prices are made up for development too: ${simulatedShareText(run.simulatedProducts, strategy.products)} products of ours priced here are marked Simulated. The recommended prices show how the rules behave and say nothing about real prices.`
        : ''}
    </SimulatedNote>
  )
}

function Toolbar({ list, view, run, strategy }: Readonly<{ list: RecommendationList; view: RecommendationsView; run: PricingRun; strategy: StrategyFigures }>) {
  return (
    <div className="flex flex-col gap-3">
      <RecommendationViews view={view} counts={list.counts} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          <span role="status" className="font-medium text-foreground">
            {list.matching === 0 ? 'No product is in this list.' : countText(list)}
          </span>
          {list.matching === 0 ? '' : `, ${SORT_LABELS[view.sort]}`}
        </p>
        <a href={exportHref(run.id, strategy.strategy_config_id)} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'whitespace-normal')} download>
          <Download aria-hidden="true" data-icon="inline-start" />
          Download every row of {strategy.name} as a CSV file
        </a>
      </div>
    </div>
  )
}

function Recommendations({ run, strategy, list, open, view }: Priced & Readonly<{ view: RecommendationsView }>) {
  const shown: RecommendationsView = { ...view, runId: view.runId === undefined ? undefined : run.id, strategyId: strategy.strategy_config_id, page: list.page, openId: open?.recommendation.id }
  return (
    <div className="flex flex-col gap-6">
      <RunLine run={run} />
      <Simulated run={run} strategy={strategy} />
      <StrategySelector strategies={run.strategies} currentId={strategy.strategy_config_id} view={shown} />
      <section aria-labelledby="recommended-heading" className="flex flex-col gap-4">
        <h2 id="recommended-heading" className="sr-only">
          Recommended prices under {strategy.name}
        </h2>
        <Toolbar list={list} view={shown} run={run} strategy={strategy} />
        <div className={withSidePanel(open !== null)}>
          <div className="flex min-w-0 flex-col gap-4">
            {list.rows.length === 0 ? null : <RecommendationTable rows={list.rows} view={shown} openId={open?.recommendation.id} />}
            <Pagination label="Pages of the recommendations" page={list.page} pageCount={list.pageCount} hrefOf={(page) => recommendationsHref({ ...shown, page, openId: undefined })} />
          </div>
          {open === null ? null : <RecommendationDetailPanel detail={open} view={shown} />}
        </div>
      </section>
    </div>
  )
}

function NotCompared({ runId }: Readonly<{ runId: number | undefined }>) {
  if (runId === undefined) return null
  return (
    <Callout tone="warning">
      <p>
        Run {runId} has not been compared. <Link href={recommendationsHref({})}>Show the newest compared run</Link>
      </p>
    </Callout>
  )
}

async function RecommendationsSection({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  await connection()
  const view = parseRecommendationsView(await searchParams)
  const data = readDatabase((tx) => load(tx, view))
  if (data === null) return <SetupNeeded />
  if (data.kind === 'priced') return <Recommendations run={data.run} strategy={data.strategy} list={data.list} open={data.open} view={view} />
  return (
    <div className="flex flex-col gap-4">
      {data.kind === 'no_run' ? <NotCompared runId={view.runId} /> : <RunLine run={data.run} />}
      <EmptyState
        title="No recommendations yet"
        description={
          data.kind === 'no_run'
            ? 'Recommended prices appear here once a run has applied a pricing strategy to the comparisons.'
            : `Run ${data.run.id} has been compared but not priced: recommended prices appear here once it has applied a pricing strategy to the comparisons.`
        }
        step="Recommend"
      />
    </div>
  )
}

export default function RecommendationsPage({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  return (
    <>
      <PageHeader title="Recommendations" description="A recommended price for each product under the chosen strategy, with the reasoning behind it." />
      <Suspense fallback={<LoadingNote label="Loading recommendations…" />}>
        <RecommendationsSection searchParams={searchParams} />
      </Suspense>
    </>
  )
}
