import type { Metadata } from 'next'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'

export const metadata: Metadata = { title: 'Recommendations' }

export default function RecommendationsPage() {
  return (
    <>
      <PageHeader title="Recommendations" description="A recommended price for each product under the chosen strategy, with the reasoning behind it." />
      <EmptyState title="No recommendations yet" description="Recommended prices appear here once a run has applied a pricing strategy to the comparisons." step="Recommend" />
    </>
  )
}
