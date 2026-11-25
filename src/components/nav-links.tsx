'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { isActiveRoute, NAV_ITEMS } from '@/lib/navigation'
import { cn } from '@/lib/utils'

/** The sidebar links. `pathname` is null while the address is not known yet: no link is marked then. */
function NavList({ pathname }: Readonly<{ pathname: string | null }>) {
  return (
    <ul className="flex flex-row gap-1 overflow-x-auto md:flex-col">
      {NAV_ITEMS.map((item) => {
        const isActive = pathname !== null && isActiveRoute(item.href, pathname)
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'block rounded-md px-3 py-1.5 text-sm whitespace-nowrap transition-colors',
                isActive
                  ? 'bg-sidebar-accent font-medium text-sidebar-accent-foreground'
                  : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground',
              )}
            >
              {item.label}
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

export function NavLinks() {
  return <NavList pathname={usePathname()} />
}

/**
 * Shown while a page whose address has a variable part (a run's number) is
 * prepared: the address is only known per request, so the links come first
 * and the current one is marked a moment later.
 */
export function NavLinksFallback() {
  return <NavList pathname={null} />
}
