import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type CalloutTone = 'info' | 'warning' | 'danger' | 'success' | 'simulated' | 'neutral'

/** Each kind: a rule down the left in the tone's colour over a faint tint of it. */
const TONES: Readonly<Record<CalloutTone, string>> = {
  info: 'border-l-info bg-info-bg text-info-text',
  warning: 'border-l-warning bg-warning-bg text-warning-text',
  danger: 'border-l-danger bg-danger-bg text-danger-text',
  success: 'border-l-success bg-success-bg text-success-text',
  simulated: 'border-l-simulated bg-simulated-bg text-simulated-text',
  neutral: 'border-l-rule text-foreground',
}

type CalloutProps = Readonly<{
  tone: CalloutTone
  /** `note` for something to know, `alert` for something that went wrong or blocks the next step. */
  role?: 'note' | 'alert' | 'status'
  title?: ReactNode
  children: ReactNode
  className?: string
  id?: string
}>

/** A message set off from the page by a coloured rule. The colour only repeats the words: they carry the meaning. */
export function Callout({ tone, role, title, children, className, id }: CalloutProps) {
  return (
    <div id={id} role={role} className={cn('border-l-[3px] px-3.5 py-2.5 text-sm [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-4', TONES[tone], className)}>
      {title === undefined ? null : <p className="font-semibold">{title}</p>}
      {children}
    </div>
  )
}
