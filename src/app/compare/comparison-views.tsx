import { LinkTabs } from '@/components/ui/link-tabs'
import { COMPARISON_SORTS, COMPARISON_VIEWS, type ComparisonList } from '@/db/queries/comparison-list'
import { SORT_LABELS, VIEW_LABELS, VIEW_NOTES } from './labels'
import { compareHref, type CompareView } from './search-params'

type ViewsProps = Readonly<{ view: CompareView; counts: ComparisonList['counts'] }>

/** The lists of the Compare table and the order of their rows, as links: each is its own address. */
export function ComparisonViews({ view, counts }: ViewsProps) {
  const lists = COMPARISON_VIEWS.map((name) => ({ key: name, href: compareHref({ ...view, view: name, page: 1 }), label: VIEW_LABELS[name], count: counts[name], isCurrent: name === view.view }))
  const orders = COMPARISON_SORTS.map((sort) => ({ key: sort, href: compareHref({ ...view, sort, page: 1 }), label: SORT_LABELS[sort], isCurrent: sort === view.sort }))
  return (
    <div className="flex flex-col gap-3">
      <LinkTabs label="Comparison lists" items={lists} />
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <p className="max-w-2xl text-sm text-pretty text-muted-foreground">{VIEW_NOTES[view.view]}</p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span aria-hidden="true" className="text-xs font-medium text-muted-foreground">
            Order
          </span>
          <LinkTabs label="Order of the rows" items={orders} currentValue="true" variant="pills" />
        </div>
      </div>
    </div>
  )
}
