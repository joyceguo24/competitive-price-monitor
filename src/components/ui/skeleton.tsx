import { cn } from '@/lib/utils'

/** A grey shape where content is about to appear. Decorative: the loading state is announced in words. */
export function Skeleton({ className }: Readonly<{ className?: string }>) {
  return <div aria-hidden="true" className={cn('rounded-md bg-muted motion-safe:animate-pulse', className)} />
}

/** The page's place while its data loads: a few cards of the shape the page will have, and the state in words. */
export function PageSkeleton({ label }: Readonly<{ label: string }>) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <p className="sr-only">{label}</p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="hidden h-28 rounded-xl sm:block" />
        <Skeleton className="hidden h-28 rounded-xl sm:block" />
      </div>
      <Skeleton className="h-10 w-2/3 rounded-lg" />
      <Skeleton className="h-80 rounded-xl" />
    </div>
  )
}
