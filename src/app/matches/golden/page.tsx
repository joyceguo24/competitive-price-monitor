import { CircleCheck, CircleDashed } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { z } from 'zod'
import { PageHeader } from '@/components/page-header'
import { Callout } from '@/components/ui/callout'
import { Card, cardClass } from '@/components/ui/card'
import { ProgressBar } from '@/components/ui/progress-bar'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadGoldenPage, type GoldenPage, type GoldenSourceRow } from '@/db/queries/golden-page'
import { cn } from '@/lib/utils'
import { readDatabase } from '../../_lib/web-data'
import { SimulatedNote } from '../../_pricing/simulated'
import type { RawSearchParams } from '../search-params'
import { DrawSampleForm, LabelForm } from './golden-forms'

export const metadata: Metadata = { title: 'Golden set' }

const GOLDEN_PATH = '/matches/golden'
const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value)
/** The product to label, from the address. Anything that is not a product number is ignored. */
const productParam = z.preprocess(first, z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)).optional().catch(undefined)

const describe = (item: Pick<GoldenSourceRow, 'brand' | 'size' | 'packCount' | 'productLine'>): string =>
  [item.brand ?? 'brand not known', item.size ?? 'size not known', item.packCount === null ? 'cells not known' : `${item.packCount} cells`, item.productLine ?? 'no product line read'].join(' · ')

function NoSample({ drawable }: Readonly<{ drawable: number }>) {
  return (
    <Card as="section" className="flex max-w-2xl flex-col items-start gap-3 border-t-[3px] border-t-navy p-4 text-sm">
      <h2 className="text-base font-semibold">No sample drawn yet</h2>
      <p className="text-pretty text-muted-foreground">
        Drawing picks {Math.min(DEFAULTS.golden.sampleSize, drawable)} of our {drawable} in-scope products at random, spread over the battery sizes, and holds every other one back as a check. The draw is made once: labels belong to
        the products they were made for.
      </p>
      {drawable === 0 ? <p>There is no product of ours to draw yet. Import a price sheet and run the pipeline first.</p> : <DrawSampleForm />}
    </Card>
  )
}

function SourceList({ page }: Readonly<{ page: GoldenPage }>) {
  return (
    <nav aria-label="Products to label" className={cn(cardClass, 'p-2 text-sm lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto')}>
      <ol className="flex flex-col gap-0.5">
        {page.sources.map((source) => {
          const isCurrent = source.productId === page.current?.productId
          const Icon = source.isLabelled ? CircleCheck : CircleDashed
          return (
            <li key={source.productId}>
              <Link
                href={`${GOLDEN_PATH}?product=${source.productId}`}
                aria-current={isCurrent ? 'page' : undefined}
                className={cn('flex items-start gap-2 rounded-md px-2.5 py-2 transition-colors hover:bg-muted', isCurrent && 'bg-primary/10 font-medium text-primary hover:bg-primary/15')}
              >
                <Icon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', source.isLabelled ? 'text-success' : 'text-muted-foreground')} />
                <span className="min-w-0">
                  {source.title}
                  <span className="block text-xs font-normal text-muted-foreground">{source.isLabelled ? 'Labelled' : 'To label'}</span>
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function Progress({ page }: Readonly<{ page: GoldenPage }>) {
  return (
    <div className="flex flex-col gap-2">
      <p role="status" className="text-sm font-medium">
        {page.labelled} of {page.sources.length} products labelled. {page.hardNegatives} of {DEFAULTS.golden.hardNegativeTarget} near misses marked.
      </p>
      <ProgressBar value={page.labelled} max={page.sources.length} label="Products labelled" tone="success" className="max-w-md" />
    </div>
  )
}

function Current({ current }: Readonly<{ current: NonNullable<GoldenPage['current']> }>) {
  const newCount = current.candidates.filter((candidate) => candidate.isNew).length
  return (
    <section aria-labelledby="golden-current" className="flex min-w-0 flex-col gap-3">
      <div>
        <h2 id="golden-current" className="text-lg font-semibold">
          {current.title}
        </h2>
        <p className="text-sm text-muted-foreground">
          Ours, item {current.externalId} · {current.model === null ? 'no model number' : `model ${current.model}`} · {describe(current)}
        </p>
      </div>
      <Callout tone="neutral" title="How to label">
        <p className="text-pretty text-muted-foreground">
          For each of their products below, say whether it is the same item as ours, the same product in another pack size, or neither. Mark a neither as a near miss when it looks like a match and is not. Judge from the products
          themselves: what the matching proposed is deliberately not shown here. Compare the model numbers as well as the titles: a brand can sell two lines in one size under titles that read alike.
        </p>
      </Callout>
      {current.candidates.length === 0 ? <p className="text-sm">The other retailer has no product of this brand or size. Save to record that.</p> : null}
      {newCount > 0 ? (
        <Callout tone="info" role="note">
          <p>{newCount} of their products below were not on file when you labelled this product. They are not part of the golden set until you have looked at them and saved again.</p>
        </Callout>
      ) : null}
      <LabelForm key={current.productId} sourceProductId={current.productId} sourceTitle={current.title} candidates={current.candidates} />
    </section>
  )
}

function Labelling({ page }: Readonly<{ page: GoldenPage }>) {
  return (
    <div className="flex flex-col gap-5">
      {page.hasSimulated ? <SimulatedNote>Our products here are made-up development rows. Labels on them show how the matching behaves and say nothing about real products.</SimulatedNote> : null}
      <Progress page={page} />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        {page.current === null ? (
          <Callout tone="success" title="Every product of the sample is labelled">
            <p>
              Pick one from the list to change its labels, then run <code translate="no">npm run golden:evaluate</code> to score the matching.
            </p>
          </Callout>
        ) : (
          <Current current={page.current} />
        )}
        <SourceList page={page} />
      </div>
    </div>
  )
}

async function GoldenSection({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  await connection()
  const productId = productParam.parse((await searchParams).product)
  const page = readDatabase((tx) => loadGoldenPage(tx, productId))
  if (page === null) return <SetupNeeded />
  return page.sources.length === 0 ? <NoSample drawable={page.drawable} /> : <Labelling page={page} />
}

export default function GoldenSetPage({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  return (
    <>
      <PageHeader
        title="Golden set"
        breadcrumbs={[{ href: '/matches', label: 'Matches' }]}
        description="A sample of our products, labelled by hand against the competitor's, to measure how often the matching is right."
      />
      <Suspense fallback={<LoadingNote label="Loading the golden set…" />}>
        <GoldenSection searchParams={searchParams} />
      </Suspense>
    </>
  )
}
