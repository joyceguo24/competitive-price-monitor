import { Target } from 'lucide-react'
import Link from 'next/link'
import { LinkTabs } from '@/components/ui/link-tabs'
import { MATCH_VIEWS, type MatchList, type MatchView } from '@/db/queries/match-list'
import { VIEW_LABELS, VIEW_NOTES } from './labels'
import { matchesHref } from './search-params'

type TabsProps = Readonly<{
  current: MatchView
  counts: MatchList['counts']
  /** The category's slug, which each list keeps; undefined for the default category. */
  category: string | undefined
}>

/** The three lists of the Matches page, as links: each is its own address. */
export function MatchTabs({ current, counts, category }: TabsProps) {
  const items = MATCH_VIEWS.map((view) => ({ key: view, href: matchesHref({ view, category }), label: VIEW_LABELS[view], count: counts[view], isCurrent: view === current }))
  const golden = (
    <Link href="/matches/golden" className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
      <Target aria-hidden="true" className="size-4" />
      Golden set
    </Link>
  )
  return (
    <div className="flex flex-col gap-2">
      <LinkTabs label="Match lists" items={items} trailing={golden} />
      <p className="max-w-3xl text-sm text-pretty text-muted-foreground">{VIEW_NOTES[current]}</p>
    </div>
  )
}
