import Link from 'next/link'
import type { PricingRun } from '@/db/queries/pricing-run'
import { formatDateTime } from '@/lib/format'

const MINUTE_MS = 60_000

/** Which run a pricing page shows, and the moment its prices were judged against. */
export function RunLine({ run }: Readonly<{ run: PricingRun }>) {
  // An ended run that is compared again keeps its own moment; the figures are newer than it.
  const wasComparedAgain = run.computedAt - run.asOf > MINUTE_MS
  return (
    <p className="text-[0.8125rem] text-muted-foreground">
      Run {run.id} · {run.categoryName} · prices as of {formatDateTime(run.asOf)}
      {wasComparedAgain ? ` · worked out again ${formatDateTime(run.computedAt)}` : ''} ·{' '}
      <Link href={`/runs/${run.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
        Run details
      </Link>
    </p>
  )
}
