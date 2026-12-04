import { CircleAlert, FlaskConical, Info, type LucideIcon, CircleCheck, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export type CalloutTone = 'info' | 'warning' | 'danger' | 'success' | 'simulated' | 'neutral'

const TONES: Readonly<Record<CalloutTone, Readonly<{ box: string; icon: LucideIcon }>>> = {
  info: { box: 'border-info-border bg-info-bg text-info-text', icon: Info },
  warning: { box: 'border-warning-border bg-warning-bg text-warning-text', icon: TriangleAlert },
  danger: { box: 'border-danger-border bg-danger-bg text-danger-text', icon: CircleAlert },
  success: { box: 'border-success-border bg-success-bg text-success-text', icon: CircleCheck },
  simulated: { box: 'border-dashed border-simulated-border bg-simulated-bg text-simulated-text', icon: FlaskConical },
  neutral: { box: 'border-border bg-muted/60 text-foreground', icon: Info },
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

/** A boxed message with an icon for its kind. The icon is decorative: the words carry the meaning. */
export function Callout({ tone, role, title, children, className, id }: CalloutProps) {
  const { box, icon: Icon } = TONES[tone]
  return (
    <div id={id} role={role} className={cn('flex gap-3 rounded-lg border px-3.5 py-3 text-sm', box, className)}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1 [&_a]:font-medium [&_a]:underline [&_a]:underline-offset-4">
        {title === undefined ? null : <p className="font-semibold">{title}</p>}
        {children}
      </div>
    </div>
  )
}
