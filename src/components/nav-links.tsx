'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LinkPending } from '@/components/ui/link-pending'
import { isActiveRoute, NAV_GROUPS } from '@/lib/navigation'
import { cn } from '@/lib/utils'

/** `bar`: the links in a row on the navy top bar. `menu`: one under another, in the menu on a narrow screen. */
export type NavLayout = 'bar' | 'menu'

type NavListProps = Readonly<{
  /** Null while the address is not known yet: no link is marked then. */
  pathname: string | null
  layout: NavLayout
  /** Called when a link is followed, so a menu that holds the list can close. */
  onNavigate?: () => void
}>

// A white focus ring inside the link: the page's blue one would barely show on the navy bar.
const BAR_LINK = 'relative flex h-full items-center px-3 text-[0.8125rem] font-medium whitespace-nowrap transition-colors focus-visible:outline-white focus-visible:-outline-offset-2'
// The current page is marked by a bar under its name as well as by colour, as on the reference screens' rail.
const BAR_ON = 'text-navy-foreground after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:bg-warm'
const BAR_OFF = 'text-navy-muted hover:bg-white/[0.06] hover:text-navy-foreground'

/** The links in a row, a thin line between the pipeline's sections, and Settings at the far end. */
function BarList({ pathname, onNavigate }: Omit<NavListProps, 'layout'>) {
  return (
    <ul className="flex h-full min-w-0 flex-1 items-stretch">
      {NAV_GROUPS.flatMap((group, groupIndex) =>
        group.items.map((item, index) => {
          const isActive = pathname !== null && isActiveRoute(item.href, pathname)
          const startsGroup = index === 0 && groupIndex > 0
          const isSetup = group.label === 'Setup'
          return (
            <li
              key={item.href}
              className={cn(
                'flex items-stretch',
                startsGroup && !isSetup && 'ml-2 before:mr-2 before:h-4 before:w-px before:self-center before:bg-white/20',
                isSetup && 'ml-auto',
              )}
            >
              <Link href={item.href} onNavigate={onNavigate} aria-current={isActive ? 'page' : undefined} className={cn(BAR_LINK, isActive ? BAR_ON : BAR_OFF)}>
                {item.label}
                <LinkPending variant="bar" className="bg-warm/70" />
              </Link>
            </li>
          )
        }),
      )}
    </ul>
  )
}

/** The links one under another in their sections, for the menu on a narrow screen. */
function MenuList({ pathname, onNavigate }: Omit<NavListProps, 'layout'>) {
  return (
    <div className="flex flex-col gap-5">
      {NAV_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="mb-1 border-b pb-1 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">{group.label}</p>
          <ul className="flex flex-col">
            {group.items.map((item) => {
              const isActive = pathname !== null && isActiveRoute(item.href, pathname)
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onNavigate={onNavigate}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-2 border-l-[3px] py-2 pr-2 pl-3 text-sm transition-colors',
                      isActive ? 'border-warm bg-muted font-semibold text-foreground' : 'border-transparent text-foreground hover:bg-muted',
                    )}
                  >
                    {item.label}
                    <LinkPending className="ml-auto text-muted-foreground" />
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </div>
  )
}

function NavList({ layout, ...props }: NavListProps) {
  return layout === 'bar' ? <BarList {...props} /> : <MenuList {...props} />
}

export function NavLinks({ onNavigate, layout = 'bar' }: Readonly<{ onNavigate?: () => void; layout?: NavLayout }>) {
  return <NavList pathname={usePathname()} layout={layout} onNavigate={onNavigate} />
}

/**
 * Shown while a page whose address has a variable part (a run's number) is
 * prepared: the address is only known per request, so the links come first
 * and the current one is marked a moment later.
 */
export function NavLinksFallback({ layout = 'bar' }: Readonly<{ layout?: NavLayout }>) {
  return <NavList pathname={null} layout={layout} />
}

/** The product's name at the left of the top bar, or at the top of the menu. It leads to the pipeline, and closes a menu it sits in. */
export function Brand({ onNavigate, tone = 'navy' }: Readonly<{ onNavigate?: () => void; tone?: 'navy' | 'plain' }>) {
  return (
    <Link
      href="/"
      onNavigate={onNavigate}
      className={cn(
        'flex shrink-0 items-center gap-2 text-[0.9375rem] font-semibold whitespace-nowrap',
        tone === 'navy' ? 'text-navy-foreground focus-visible:outline-white focus-visible:-outline-offset-2' : 'text-foreground',
      )}
    >
      <span aria-hidden="true" className={cn('size-2.5', tone === 'navy' ? 'bg-warm' : 'bg-navy')} />
      Competitive Price Monitor
    </Link>
  )
}
