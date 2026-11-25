import type { Metadata } from 'next'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'

export const metadata: Metadata = { title: 'Compare' }

export default function ComparePage() {
  return (
    <>
      <PageHeader title="Compare" description="Our price against the competitor's equivalent price for every matched product." />
      <EmptyState title="No comparisons yet" description="Price gaps appear here once a run has compared matched products." step="Compare" />
    </>
  )
}
