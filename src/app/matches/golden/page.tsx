import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { PageHeader } from '@/components/page-header'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadGoldenPage, type GoldenPage, type GoldenSourceRow } from '@/db/queries/golden-page'
import { z } from 'zod'
import { readDatabase } from '../../_lib/web-data'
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
    <section className="flex max-w-2xl flex-col gap-3 rounded-lg border border-dashed p-6 text-sm">
      <h2 className="text-base font-medium">No sample drawn yet</h2>
      <p>
        Drawing picks {Math.min(DEFAULTS.golden.sampleSize, drawable)} of our {drawable} in-scope products at random, spread over the battery sizes, and holds every other one back as a check. The draw is made once: labels belong to the
        products they were made for.
      </p>
      {drawable === 0 ? <p>There is no product of ours to draw yet. Import a price sheet and run the pipeline first.</p> : <DrawSampleForm />}
    </section>
  )
}

function SourceList({ page }: Readonly<{ page: GoldenPage }>) {
  return (
    <nav aria-label="Products to label" className="rounded-md border p-3 text-sm">
      <ol className="flex flex-col gap-1">
        {page.sources.map((source) => (
          <li key={source.productId}>
            <Link href={`${GOLDEN_PATH}?product=${source.productId}`} aria-current={source.productId === page.current?.productId ? 'page' : undefined} className="underline-offset-4 hover:underline aria-[current=page]:font-medium">
              {source.title}
            </Link>
            <span className="text-muted-foreground"> · {source.isLabelled ? 'Labelled' : 'To label'}</span>
          </li>
        ))}
      </ol>
    </nav>
  )
}

function Labelling({ page }: Readonly<{ page: GoldenPage }>) {
  const { current } = page
  return (
    <div className="flex flex-col gap-4">
      {page.hasSimulated ? (
        <p role="note" className="rounded-md border border-dashed p-3 text-sm">
          Our products here are made-up development rows. Labels on them show how the matching behaves and say nothing about real products.
        </p>
      ) : null}
      <p role="status" className="text-sm text-muted-foreground">
        {page.labelled} of {page.sources.length} products labelled. {page.hardNegatives} of {DEFAULTS.golden.hardNegativeTarget} near misses marked.
      </p>
      {current === null ? (
        <p className="text-sm">Every product of the sample is labelled. Pick one from the list to change its labels, then run npm run golden:evaluate to score the matching.</p>
      ) : (
        <section aria-labelledby="golden-current" className="flex flex-col gap-3">
          <h2 id="golden-current" className="text-base font-medium">
            {current.title}
          </h2>
          <p className="text-sm text-muted-foreground">
            Ours, item {current.externalId} · {current.model === null ? 'no model number' : `model ${current.model}`} · {describe(current)}
          </p>
          <p className="max-w-2xl text-sm">
            For each of their products below, say whether it is the same item as ours, the same product in another pack size, or neither. Mark a neither as a near miss when it looks like a match and is not. Judge from the products
            themselves: what the matching proposed is deliberately not shown here. Compare the model numbers as well as the titles: a brand can sell two lines in one size under titles that read alike.
          </p>
          {current.candidates.length === 0 ? <p className="text-sm">The other retailer has no product of this brand or size. Save to record that.</p> : null}
          {current.candidates.some((candidate) => candidate.isNew) ? (
            <p role="note" className="max-w-2xl rounded-md border border-dashed p-3 text-sm">
              {current.candidates.filter((candidate) => candidate.isNew).length} of their products below were not on file when you labelled this product. They are not part of the golden set until you have looked at them and saved again.
            </p>
          ) : null}
          <LabelForm key={current.productId} sourceProductId={current.productId} sourceTitle={current.title} candidates={current.candidates} />
        </section>
      )}
      <SourceList page={page} />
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
      <PageHeader title="Golden set" description="A sample of our products, labelled by hand against the competitor's, to measure how often the matching is right." />
      <p className="text-sm">
        <Link href="/matches" className="underline underline-offset-4">
          Back to the matches
        </Link>
      </p>
      <Suspense fallback={<LoadingNote label="Loading the golden set" />}>
        <GoldenSection searchParams={searchParams} />
      </Suspense>
    </>
  )
}
