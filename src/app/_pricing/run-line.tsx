import { ArrowUpRight, CalendarClock } from 'lucide-react'
import Link from 'next/link'
import type { PricingRun } from '@/db/queries/pricing-run'
import { formatDateTime } from '@/lib/format'

const MINUTE_MS = 60_000

/** Which run a pricing page shows, and the moment its prices were judged against. */
export function RunLine({ run }: Readonly<{ run: PricingRun }>) {
  // An ended run that is compared again keeps its own moment; the figures are newer than it.
  const wasComparedAgain = run.computedAt - run.asOf > MINUTE_MS
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
      <CalendarClock aria-hidden="true" className="size-4 shrink-0" />
      Run {run.id} · {run.categoryName} · prices as of {formatDateTime(run.asOf)}
      {wasComparedAgain ? ` · worked out again ${formatDateTime(run.computedAt)}` : ''} ·{' '}
      <Link href={`/runs/${run.id}`} className="inline-flex items-center gap-0.5 font-medium text-primary underline-offset-4 hover:underline">
        Run details
        <ArrowUpRight aria-hidden="true" className="size-3.5" />
      </Link>
    </p>
  )
}
