import type { Metadata } from 'next'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'

export const metadata: Metadata = { title: 'Products' }

export default function ProductsPage() {
  return (
    <>
      <PageHeader title="Products" description="Every product collected from both retailers, with its normalized attributes and price history." />
      <EmptyState title="No products yet" description="Products appear here once a pipeline run has collected prices from both retailers." step="Collect" />
    </>
  )
}
