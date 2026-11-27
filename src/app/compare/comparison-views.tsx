import Link from 'next/link'
import { COMPARISON_SORTS, COMPARISON_VIEWS, type ComparisonList } from '@/db/queries/comparison-list'
import { SORT_LABELS, VIEW_LABELS, VIEW_NOTES } from './labels'
import { compareHref, type CompareView } from './search-params'

const ON = 'rounded-md bg-muted px-3 py-1 font-medium'
const OFF = 'rounded-md px-3 py-1 text-muted-foreground hover:bg-muted'

type ViewsProps = Readonly<{ view: CompareView; counts: ComparisonList['counts'] }>

/** The lists of the Compare table and the order of their rows, as links: each is its own address. */
export function ComparisonViews({ view, counts }: ViewsProps) {
  return (
    <div className="flex flex-col gap-2">
      <nav aria-label="Comparison lists" className="flex flex-wrap gap-2 border-b pb-2 text-sm">
        {COMPARISON_VIEWS.map((name) => (
          <Link key={name} href={compareHref({ ...view, view: name, page: 1 })} aria-current={name === view.view ? 'page' : undefined} className={name === view.view ? ON : OFF}>
            {VIEW_LABELS[name]} ({counts[name]})
          </Link>
        ))}
      </nav>
      <p className="max-w-2xl text-sm text-muted-foreground">{VIEW_NOTES[view.view]}</p>
      <nav aria-label="Order of the rows" className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Order:</span>
        {COMPARISON_SORTS.map((sort) => (
          <Link key={sort} href={compareHref({ ...view, sort, page: 1 })} aria-current={sort === view.sort ? 'true' : undefined} className={sort === view.sort ? ON : OFF}>
            {SORT_LABELS[sort]}
          </Link>
        ))}
      </nav>
    </div>
  )
}
