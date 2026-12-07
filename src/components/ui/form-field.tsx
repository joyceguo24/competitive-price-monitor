import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** The look of a native text box or list. Native controls stay: they work with the keyboard, autofill and every browser's own accessibility. */
export const controlClass =
  'h-8 w-full min-w-0 rounded-md border border-input bg-card px-2 text-[0.8125rem] font-normal tracking-normal text-foreground normal-case transition-[border-color,box-shadow] outline-none placeholder:text-muted-foreground hover:border-foreground/50 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-60'

/** A native list gets room on the right for its arrow. */
export const selectClass = cn(controlClass, 'cursor-pointer pr-8')

type FieldProps = Readonly<{ label: ReactNode; children: ReactNode; className?: string; hint?: ReactNode }>

/** A label wrapped around its control, so a click on the words reaches the control and the two are one target. */
export function Field({ label, children, className, hint }: FieldProps) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1 text-[0.6875rem] font-semibold tracking-[0.07em] text-muted-foreground uppercase', className)}>
      {label}
      {children}
      {hint === undefined ? null : <span className="font-normal tracking-normal normal-case">{hint}</span>}
    </label>
  )
}
