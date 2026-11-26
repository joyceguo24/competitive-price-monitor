import Link from 'next/link'
import { MATCH_VIEWS, type MatchList, type MatchView } from '@/db/queries/match-list'
import { VIEW_LABELS, VIEW_NOTES } from './labels'
import { matchesHref } from './search-params'

type TabsProps = Readonly<{ current: MatchView; counts: MatchList['counts'] }>

/** The three lists of the Matches page, as links: each is its own address. */
export function MatchTabs({ current, counts }: TabsProps) {
  return (
    <div className="flex flex-col gap-2">
      <nav aria-label="Match lists" className="flex flex-wrap gap-2 border-b pb-2 text-sm">
        {MATCH_VIEWS.map((view) => (
          <Link
            key={view}
            href={matchesHref({ view })}
            aria-current={view === current ? 'page' : undefined}
            className={view === current ? 'rounded-md bg-muted px-3 py-1 font-medium' : 'rounded-md px-3 py-1 text-muted-foreground hover:bg-muted'}
          >
            {VIEW_LABELS[view]} ({counts[view]})
          </Link>
        ))}
        <Link href="/matches/golden" className="ml-auto rounded-md px-3 py-1 text-muted-foreground hover:bg-muted">
          Golden set
        </Link>
      </nav>
      <p className="max-w-2xl text-sm text-muted-foreground">{VIEW_NOTES[current]}</p>
    </div>
  )
}
