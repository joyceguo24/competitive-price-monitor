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
import { listRootCategories } from '@/db/queries/root-categories'
import { cn } from '@/lib/utils'
import { type CategoryScope, scopeAt, scopeOf } from '../_categories/category-param'
import { CategorySwitcher } from '../_categories/category-switcher'
import { readDatabase } from '../_lib/web-data'
import { pipelineHref } from '../_pipeline/search-params'
import { Pagination } from '../_pricing/pagination'
import { RunLine } from '../_pricing/run-line'
import { SimulatedNote, simulatedShareText } from '../_pricing/simulated'
import { labelsFor } from '../_profiles/labels'
import { SORT_LABELS } from './labels'
import { RecommendationDetailPanel } from './recommendation-detail'
import { RecommendationTable } from './recommendation-table'
import { RecommendationViews } from './recommendation-views'
import { exportHref, parseRecommendationsView, recommendationsHref, type RawSearchParams, type RecommendationsView } from './search-params'
import { StrategySelector } from './strategy-selector'

export const metadata: Metadata = { title: 'Recommendations' }

type Priced = Readonly<{ run: PricingRun; strategy: StrategyFigures; list: RecommendationList; open: RecommendationDetail | null }>
type Loaded = Readonly<{ scope: CategoryScope }> &
  (Readonly<{ kind: 'no_run' }> | Readonly<{ kind: 'not_priced'; run: PricingRun }> | (Readonly<{ kind: 'priced' }> & Priced))

/** The run the address names, whatever its category, or the newest compared run of the category it names (the default one when it names none). */
function load(tx: Executor, view: RecommendationsView): Loaded {
  const asked = scopeOf(listRootCategories(tx), view.category)
  const run = loadPricingRun(tx, view.runId, asked.current?.id)
  if (run === null) return { kind: 'no_run', scope: asked }
  const scope = scopeAt(asked, run.categoryId)
  // The strategy asked for, or the run's first: an address may name one the run was not priced under.
  const strategy = run.strategies.find((figures) => figures.strategy_config_id === view.strategyId) ?? run.strategies[0]
  if (strategy === undefined) return { kind: 'not_priced', run, scope }
  const strategyConfigId = strategy.strategy_config_id
  const list = loadRecommendationList(tx, { runId: run.id, strategyConfigId, view: view.view, sort: view.sort, page: view.page }, DEFAULTS.dashboard.recommendationPageSize)
  const opened = view.openId === undefined ? null : loadRecommendationDetail(tx, view.openId)
  // A row of another run or strategy is not opened here: the address was typed or is out of date.
  const isShown = opened !== null && opened.recommendation.runId === run.id && opened.recommendation.strategyConfigId === strategyConfigId
  return { kind: 'priced', run, strategy, list, open: isShown ? opened : null, scope }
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

function Recommendations({ run, strategy, list, open, view, category }: Priced & Readonly<{ view: RecommendationsView; category: string | undefined }>) {
  const shown: RecommendationsView = {
    ...view,
    category,
    runId: view.runId === undefined ? undefined : run.id,
    strategyId: strategy.strategy_config_id,
    page: list.page,
    openId: open?.recommendation.id,
  }
  // The run's category names the unit its notes speak of: a cell for batteries, a bag for trash bags.
  const labels = labelsFor(run.profile)
  return (
    <div className="flex flex-col gap-6">
      <RunLine run={run} />
      <Simulated run={run} strategy={strategy} />
      <StrategySelector strategies={run.strategies} currentId={strategy.strategy_config_id} view={shown} unit={labels.unit} />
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
          {open === null ? null : <RecommendationDetailPanel detail={open} view={shown} labels={labels} />}
        </div>
      </section>
    </div>
  )
}

function NotCompared({ runId, category }: Readonly<{ runId: number | undefined; category: string | undefined }>) {
  if (runId === undefined) return null
  return (
    <Callout tone="warning">
      <p>
        Run {runId} has not been compared. <Link href={recommendationsHref({ category })}>Show the newest compared run</Link>
      </p>
    </Callout>
  )
}

/** A run that is not there or not priced: said plainly, with the way back. */
function NothingPriced({ data, runId }: Readonly<{ data: Exclude<Loaded, { kind: 'priced' }>; runId: number | undefined }>) {
  return (
    <div className="flex flex-col gap-4">
      {data.kind === 'no_run' ? <NotCompared runId={runId} category={data.scope.param} /> : <RunLine run={data.run} />}
      <EmptyState
        title="No recommendations yet"
        description={
          data.kind === 'no_run'
            ? 'Recommended prices appear here once a run has applied a pricing strategy to the comparisons.'
            : `Run ${data.run.id} has been compared but not priced: recommended prices appear here once it has applied a pricing strategy to the comparisons.`
        }
        step="Recommend"
        pipelineHref={pipelineHref(data.scope.param)}
      />
    </div>
  )
}

async function RecommendationsSection({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  await connection()
  const view = parseRecommendationsView(await searchParams)
  const data = readDatabase((tx) => load(tx, view))
  if (data === null) return <SetupNeeded />
  return (
    <>
      <CategorySwitcher scope={data.scope} hrefOf={(category) => recommendationsHref({ category })} />
      {data.kind === 'priced' ? (
        <Recommendations run={data.run} strategy={data.strategy} list={data.list} open={data.open} view={view} category={data.scope.param} />
      ) : (
        <NothingPriced data={data} runId={view.runId} />
      )}
    </>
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
