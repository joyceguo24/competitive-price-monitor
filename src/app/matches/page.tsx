import type { Metadata } from 'next'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'

export const metadata: Metadata = { title: 'Matches' }

export default function MatchesPage() {
  return (
    <>
      <PageHeader title="Matches" description="Pairs of our products and the competitor's, with the evidence for each match and a review queue." />
      <EmptyState title="No matches yet" description="Matches appear here once a run has paired our products with the competitor's." step="Match" />
    </>
  )
}
