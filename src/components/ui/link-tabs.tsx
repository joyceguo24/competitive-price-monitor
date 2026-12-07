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
    nav: 'flex flex-wrap items-end gap-x-0.5 gap-y-2 border-b border-rule',
    link: 'relative -mb-px inline-flex items-center gap-1.5 border-b-[3px] px-3 pt-1 pb-2 text-sm transition-colors',
    on: 'border-us font-semibold text-foreground',
    off: 'border-transparent font-medium text-muted-foreground hover:border-border hover:text-foreground',
    count: 'text-xs font-normal tabular-nums',
    countOn: 'text-foreground',
    countOff: 'text-muted-foreground',
  },
  // A segmented control: the choices side by side in one frame, the current one filled.
  pills: {
    nav: 'inline-flex flex-wrap items-stretch border border-input bg-card',
    link: 'relative inline-flex items-center gap-1.5 border-l border-input px-2.5 py-1 text-[0.8125rem] font-medium transition-colors first:border-l-0',
    on: 'bg-navy text-navy-foreground',
    off: 'text-foreground hover:bg-muted',
    count: 'text-xs font-normal tabular-nums',
    countOn: 'text-navy-muted',
    countOff: 'text-muted-foreground',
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
