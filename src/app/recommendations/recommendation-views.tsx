import Link from 'next/link'
import { RECOMMENDATION_VIEWS, type RecommendationList } from '@/db/queries/recommendation-list'
import { VIEW_LABELS } from './labels'
import { recommendationsHref, type RecommendationsView } from './search-params'

const ON = 'rounded-md bg-muted px-3 py-1 font-medium'
const OFF = 'rounded-md px-3 py-1 text-muted-foreground hover:bg-muted'

type ViewsProps = Readonly<{ view: RecommendationsView; counts: RecommendationList['counts'] }>

/** The lists of the Recommendations table, as links: each is its own address. */
export function RecommendationViews({ view, counts }: ViewsProps) {
  return (
    <nav aria-label="Recommendation lists" className="flex flex-wrap gap-2 border-b pb-2 text-sm">
      {RECOMMENDATION_VIEWS.map((name) => (
        <Link
          key={name}
          href={recommendationsHref({ ...view, view: name, page: 1, openId: undefined })}
          aria-current={name === view.view ? 'page' : undefined}
          className={name === view.view ? ON : OFF}
        >
          {VIEW_LABELS[name]} ({counts[name]})
        </Link>
      ))}
    </nav>
  )
}
