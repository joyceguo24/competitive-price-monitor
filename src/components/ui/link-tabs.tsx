import Link from 'next/link'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { LinkPending } from './link-pending'

export type LinkTab = Readonly<{
  key: string
  href: string
  label: string
  /** Shown beside the label, and read with it as "Label (3)". */
  count?: number
  isCurrent: boolean
}>

type LinkTabsProps = Readonly<{
  /** The landmark's name: each list of tabs is a navigation of its own. */
  label: string
  items: readonly LinkTab[]
  /** `page` for lists that change what the page shows; `true` for an order or a setting of the same list. */
  currentValue?: 'page' | 'true'
  variant?: 'underline' | 'pills'
  /** Links or controls at the far end of the row, such as a link to a related page. */
  trailing?: ReactNode
  className?: string
}>

const STYLES = {
  underline: {
    nav: 'flex flex-wrap items-end gap-x-1 gap-y-2 border-b',
    link: 'relative -mb-px inline-flex items-center gap-1.5 border-b-2 px-2.5 pt-1 pb-2 text-sm font-medium transition-colors',
    on: 'border-primary text-foreground',
    off: 'border-transparent text-muted-foreground hover:border-border hover:text-foreground',
    count: 'rounded-full px-1.5 text-xs tabular-nums',
    countOn: 'bg-primary/10 text-primary',
    countOff: 'bg-muted text-muted-foreground',
  },
  pills: {
    nav: 'flex flex-wrap items-center gap-1 rounded-lg border bg-muted/50 p-1',
    link: 'relative inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium transition-colors',
    on: 'bg-card text-foreground shadow-xs ring-1 ring-border',
    off: 'text-muted-foreground hover:bg-card/70 hover:text-foreground',
    count: 'rounded-full px-1.5 text-xs tabular-nums',
    countOn: 'bg-primary/10 text-primary',
    countOff: 'bg-muted text-muted-foreground',
  },
} as const

/** "We are cheaper (24)": what a list is called with its count, as it is read out. */
export const tabName = (tab: Pick<LinkTab, 'label' | 'count'>): string => (tab.count === undefined ? tab.label : `${tab.label} (${tab.count})`)

/**
 * Tabs that are links: each list is its own address, so it can be bookmarked,
 * opened in a new tab, and reached with the browser's back button.
 */
export function LinkTabs({ label, items, currentValue = 'page', variant = 'underline', trailing, className }: LinkTabsProps) {
  const style = STYLES[variant]
  return (
    <nav aria-label={label} className={cn(style.nav, className)}>
      {items.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          scroll={false}
          aria-label={tab.count === undefined ? undefined : tabName(tab)}
          aria-current={tab.isCurrent ? currentValue : undefined}
          className={cn(style.link, tab.isCurrent ? style.on : style.off)}
        >
          {tab.label}
          {tab.count === undefined ? null : <span className={cn(style.count, tab.isCurrent ? style.countOn : style.countOff)}>{tab.count}</span>}
          <LinkPending variant="bar" />
        </Link>
      ))}
      {trailing === undefined ? null : <div className="ml-auto flex items-center gap-1 pb-1">{trailing}</div>}
    </nav>
  )
}
