'use client'

import { ArrowLeftRight, ChartColumnBig, FolderTree, GitCompareArrows, type LucideIcon, Package, Settings, Tags, Workflow } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LinkPending } from '@/components/ui/link-pending'
import { isActiveRoute, NAV_GROUPS, type NavIcon } from '@/lib/navigation'
import { cn } from '@/lib/utils'

const ICONS: Readonly<Record<NavIcon, LucideIcon>> = {
  pipeline: Workflow,
  categories: FolderTree,
  products: Package,
  matches: GitCompareArrows,
  compare: ChartColumnBig,
  recommendations: Tags,
  settings: Settings,
}

type NavListProps = Readonly<{
  /** Null while the address is not known yet: no link is marked then. */
  pathname: string | null
  /** Called when a link is followed, so a menu that holds the list can close. */
  onNavigate?: () => void
}>

/** The sidebar links in their sections. Every link has a text label; the icons only help the eye. */
function NavList({ pathname, onNavigate }: NavListProps) {
  return (
    <div className="flex flex-col gap-5">
      {NAV_GROUPS.map((group) => (
        <div key={group.label}>
          <p className="mb-1 px-3 text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">{group.label}</p>
          <ul className="flex flex-col gap-0.5">
            {group.items.map((item) => {
              const isActive = pathname !== null && isActiveRoute(item.href, pathname)
              const Icon = ICONS[item.icon]
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onNavigate={onNavigate}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      'group/nav relative flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors',
                      // The current page is marked by weight and a bar as well as by colour.
                      isActive
                        ? 'bg-sidebar-accent font-semibold text-sidebar-accent-foreground before:absolute before:inset-y-1.5 before:left-0 before:w-1 before:rounded-full before:bg-sidebar-primary'
                        : 'font-medium text-sidebar-foreground hover:bg-muted hover:text-foreground',
                    )}
                  >
                    <Icon aria-hidden="true" className={cn('size-4 shrink-0', isActive ? 'text-sidebar-accent-foreground' : 'text-muted-foreground group-hover/nav:text-foreground')} />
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

export function NavLinks({ onNavigate }: Readonly<{ onNavigate?: () => void }>) {
  return <NavList pathname={usePathname()} onNavigate={onNavigate} />
}

/**
 * Shown while a page whose address has a variable part (a run's number) is
 * prepared: the address is only known per request, so the links come first
 * and the current one is marked a moment later.
 */
export function NavLinksFallback() {
  return <NavList pathname={null} />
}

/** The product's name, as it heads the sidebar and the mobile bar. It leads to the pipeline, and closes a menu it sits in. */
export function Brand({ onNavigate }: Readonly<{ onNavigate?: () => void }>) {
  return (
    <Link href="/" onNavigate={onNavigate} className="flex items-center gap-2.5 rounded-md px-1 py-1">
      <span aria-hidden="true" className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
        <ArrowLeftRight className="size-4" />
      </span>
      <span className="flex flex-col leading-tight">
        <span className="text-sm font-semibold tracking-tight">Pricing Intelligence</span>
        <span className="text-xs text-muted-foreground">Competitive pricing</span>
      </span>
    </Link>
  )
}
