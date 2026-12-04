import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The look of every table of the dashboard. Semantics stay with the caller:
 * a row's first cell is a `th scope="row"` where the row names a thing.
 */

type FrameProps = Readonly<{
  children: ReactNode
  className?: string
  /** Long lists scroll inside the frame on larger screens, so the column headings stay in view. */
  scrollable?: boolean
}>

/** The card a table sits in. It scrolls sideways on a narrow screen rather than squeezing the columns. */
export function TableFrame({ children, className, scrollable = false }: FrameProps) {
  return (
    <div
      className={cn(
        'overflow-x-auto overscroll-x-contain rounded-xl border border-border/70 bg-card shadow-card',
        // No scroll containment downwards: at the end of the table the page carries on scrolling to the pages below it.
        scrollable && 'md:max-h-[calc(100dvh-10rem)] md:overflow-y-auto',
        className,
      )}
    >
      {children}
    </div>
  )
}

export const tableClass = 'w-full border-collapse text-left text-sm'

/** Column headings stick to the top of a scrolling frame: white capitals on navy. */
export const theadClass = 'sticky top-0 z-10 bg-navy text-[0.6875rem] tracking-wider text-navy-foreground uppercase'

const EDGE = 'first:pl-4 last:pr-4 sm:first:pl-5 sm:last:pr-5'

export function Th({ className, ...props }: ComponentProps<'th'>) {
  return <th className={cn('h-10 px-3 align-middle font-semibold whitespace-nowrap', EDGE, className)} {...props} />
}

export function Td({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('px-3 py-2.5 align-top', EDGE, className)} {...props} />
}

/** The first cell of a row that names what the row is about. */
export function RowHeader({ className, ...props }: ComponentProps<'th'>) {
  return <th scope="row" className={cn('px-3 py-2.5 text-left align-top font-normal', EDGE, className)} {...props} />
}

/** A body row: a light line between rows, a hover tint, and a stronger tint for the row whose details are open. */
export const rowClass = 'border-t border-border/70 transition-colors hover:bg-muted/40 aria-[current=true]:bg-primary/[0.06] aria-[current=true]:shadow-[inset_3px_0_0_var(--primary)]'

/** Money and counts line up by digit. */
export const numericClass = 'text-right tabular-nums whitespace-nowrap'
