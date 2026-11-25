'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { isActiveRoute, NAV_ITEMS } from '@/lib/navigation'
import { cn } from '@/lib/utils'

export function NavLinks() {
  const pathname = usePathname()
  return (
    <ul className="flex flex-row gap-1 overflow-x-auto md:flex-col">
      {NAV_ITEMS.map((item) => {
        const isActive = isActiveRoute(item.href, pathname)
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
