import { ChevronRight } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

export type Crumb = Readonly<{ href: string; label: string }>

type PageHeaderProps = Readonly<{
  title: string
  description: ReactNode
  /** The pages above this one, outermost first. The page itself is not repeated. */
  breadcrumbs?: readonly Crumb[]
  /** The page's own actions, on the right of the title. */
  actions?: ReactNode
}>

function Breadcrumbs({ crumbs, current }: Readonly<{ crumbs: readonly Crumb[]; current: string }>) {
  return (
    <nav aria-label="Breadcrumb" className="mb-2">
      <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        {crumbs.map((crumb) => (
          <li key={crumb.href} className="flex items-center gap-1">
            <Link href={crumb.href} className="rounded-sm transition-colors hover:text-foreground">
              {crumb.label}
            </Link>
            <ChevronRight aria-hidden="true" className="size-3.5" />
          </li>
        ))}
        <li aria-current="page" className="text-foreground">
          {current}
        </li>
      </ol>
    </nav>
  )
}

export function PageHeader({ title, description, breadcrumbs, actions }: PageHeaderProps) {
  return (
    <header className="mb-6 sm:mb-8">
      {breadcrumbs === undefined || breadcrumbs.length === 0 ? null : <Breadcrumbs crumbs={breadcrumbs} current={title} />}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-pretty text-muted-foreground">{description}</p>
        </div>
        {actions === undefined ? null : <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  )
}
