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

/**
 * The frame a table sits in: a hairline and square corners. It scrolls sideways on a narrow screen rather than
 * squeezing the columns. It is `relative` so that text kept for screen readers (absolutely positioned) is placed,
 * and clipped, inside the frame: placed against the page instead, the rows scrolled out of sight made the page
 * thousands of pixels taller than its content.
 */
export function TableFrame({ children, className, scrollable = false }: FrameProps) {
  return (
    <div
      className={cn(
        'relative overflow-x-auto overscroll-x-contain border border-border bg-card',
        // No scroll containment downwards: at the end of the table the page carries on scrolling to the pages below it.
        scrollable && 'md:max-h-[calc(100dvh-10rem)] md:overflow-y-auto',
        className,
      )}
    >
      {children}
    </div>
  )
}

export const tableClass = 'w-full border-collapse text-left text-[0.8125rem]'

/** Column headings stick to the top of a scrolling frame: white capitals on navy, as on the reference screens. */
export const theadClass = 'sticky top-0 z-10 bg-navy text-[0.6875rem] tracking-[0.07em] text-navy-foreground uppercase'

const EDGE = 'first:pl-4 last:pr-4'

export function Th({ className, ...props }: ComponentProps<'th'>) {
  return <th className={cn('h-9 px-3 align-middle font-semibold whitespace-nowrap', EDGE, className)} {...props} />
}

export function Td({ className, ...props }: ComponentProps<'td'>) {
  return <td className={cn('px-3 py-2 align-top', EDGE, className)} {...props} />
}

/** The first cell of a row that names what the row is about. */
export function RowHeader({ className, ...props }: ComponentProps<'th'>) {
  return <th scope="row" className={cn('px-3 py-2 text-left align-top font-normal', EDGE, className)} {...props} />
}

/** A body row: a hairline between rows, a hover tint, and a blue outline round the row whose details are open. */
export const rowClass = 'border-t border-border transition-colors hover:bg-muted aria-[current=true]:bg-us-soft/35 aria-[current=true]:outline-2 aria-[current=true]:-outline-offset-2 aria-[current=true]:outline-us'

/** Money and counts line up by digit. */
export const numericClass = 'text-right tabular-nums whitespace-nowrap'
