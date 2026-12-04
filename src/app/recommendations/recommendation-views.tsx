import { LinkTabs } from '@/components/ui/link-tabs'
import { RECOMMENDATION_VIEWS, type RecommendationList } from '@/db/queries/recommendation-list'
import { VIEW_LABELS } from './labels'
import { recommendationsHref, type RecommendationsView } from './search-params'

type ViewsProps = Readonly<{ view: RecommendationsView; counts: RecommendationList['counts'] }>

/** The lists of the Recommendations table, as links: each is its own address. */
export function RecommendationViews({ view, counts }: ViewsProps) {
  const items = RECOMMENDATION_VIEWS.map((name) => ({
    key: name,
    href: recommendationsHref({ ...view, view: name, page: 1, openId: undefined }),
    label: VIEW_LABELS[name],
    count: counts[name],
    isCurrent: name === view.view,
  }))
  return <LinkTabs label="Recommendation lists" items={items} />
}
