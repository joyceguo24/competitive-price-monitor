import { ChevronLeft, ChevronRight } from 'lucide-react'
import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { LinkPending } from '@/components/ui/link-pending'
import { cn } from '@/lib/utils'

type PaginationProps = Readonly<{
  label: string
  page: number
  pageCount: number
  /** The address of a page of the same view. */
  hrefOf: (page: number) => string
}>

const STEP = cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'gap-1')
const OFF = cn(STEP, 'pointer-events-none opacity-50')

/** Previous and next links for a list that is paged on the server. Nothing for a list of one page. */
export function Pagination({ label, page, pageCount, hrefOf }: PaginationProps) {
  if (pageCount <= 1) return null
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-3 text-sm sm:justify-end">
      {page > 1 ? (
        <Link href={hrefOf(page - 1)} className={STEP} rel="prev">
          <ChevronLeft aria-hidden="true" />
          Previous
          <LinkPending />
        </Link>
      ) : (
        <span className={OFF} aria-disabled="true">
          <ChevronLeft aria-hidden="true" />
          Previous
        </span>
      )}
      <span className="text-muted-foreground tabular-nums">
        Page {page} of {pageCount}
      </span>
      {page < pageCount ? (
        <Link href={hrefOf(page + 1)} className={STEP} rel="next">
          <LinkPending />
          Next
          <ChevronRight aria-hidden="true" />
        </Link>
      ) : (
        <span className={OFF} aria-disabled="true">
          Next
          <ChevronRight aria-hidden="true" />
        </span>
      )}
    </nav>
  )
}
