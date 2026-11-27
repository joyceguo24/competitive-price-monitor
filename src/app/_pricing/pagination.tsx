import Link from 'next/link'

type PaginationProps = Readonly<{
  label: string
  page: number
  pageCount: number
  /** The address of a page of the same view. */
  hrefOf: (page: number) => string
}>

const LINK = 'rounded-md border px-3 py-1 hover:bg-muted'
const OFF = 'rounded-md border px-3 py-1 text-muted-foreground opacity-50'

/** Previous and next links for a list that is paged on the server. Nothing for a list of one page. */
export function Pagination({ label, page, pageCount, hrefOf }: PaginationProps) {
  if (pageCount <= 1) return null
  return (
    <nav aria-label={label} className="flex items-center gap-3 text-sm">
      {page > 1 ? (
        <Link href={hrefOf(page - 1)} className={LINK} rel="prev">
          Previous
        </Link>
      ) : (
        <span className={OFF} aria-disabled="true">
          Previous
        </span>
      )}
      <span>
        Page {page} of {pageCount}
      </span>
      {page < pageCount ? (
        <Link href={hrefOf(page + 1)} className={LINK} rel="next">
          Next
        </Link>
      ) : (
        <span className={OFF} aria-disabled="true">
          Next
        </span>
      )}
    </nav>
  )
}
