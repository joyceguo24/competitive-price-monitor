import { cn } from '@/lib/utils'

/** A grey shape where content is about to appear. Decorative: the loading state is announced in words. */
export function Skeleton({ className }: Readonly<{ className?: string }>) {
  return <div aria-hidden="true" className={cn('bg-muted motion-safe:animate-pulse', className)} />
}

/** The page's place while its data loads: a figures strip and a table of the shape the page will have, and the state in words. */
export function PageSkeleton({ label }: Readonly<{ label: string }>) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <p className="sr-only">{label}</p>
      <Skeleton className="h-9 w-1/3" />
      <div className="grid border sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="m-4 h-20" />
        <Skeleton className="m-4 h-20" />
        <Skeleton className="m-4 hidden h-20 sm:block" />
        <Skeleton className="m-4 hidden h-20 sm:block" />
      </div>
      <Skeleton className="h-80" />
    </div>
  )
}
