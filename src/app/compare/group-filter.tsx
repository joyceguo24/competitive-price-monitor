import { LinkTabs } from '@/components/ui/link-tabs'
import type { OverviewGroup } from '@/core/compare/overview'
import type { GroupWords } from './group-words'
import { compareHref, type CompareView } from './search-params'

type FilterProps = Readonly<{
  shown: CompareView
  /** Every group of the run's profile, in order. */
  groups: readonly OverviewGroup[]
  /** The groups the overview has figures for: only these are offered, beside the one chosen. */
  present: ReadonlySet<string>
  words: GroupWords
}>

/** The groups as links (the batteries' sizes): one narrows the table to that group, as the reference screens' category filter does. */
export function GroupFilter({ shown, groups, present, words }: FilterProps) {
  const offered = groups.filter((group) => present.has(group.key) || shown.size === group.key)
  const items = [
    { key: 'all', href: compareHref({ ...shown, size: undefined, page: 1, rowId: undefined }), label: words.all, isCurrent: shown.size === undefined },
    ...offered.map((group) => ({
      key: `group:${group.key}`,
      href: compareHref({ ...shown, size: group.key, page: 1, rowId: undefined }),
      label: group.label,
      isCurrent: shown.size === group.key,
    })),
  ]
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span aria-hidden="true" className="text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">
        {words.heading}
      </span>
      <LinkTabs label={words.landmark} items={items} currentValue="true" variant="pills" />
    </div>
  )
}
