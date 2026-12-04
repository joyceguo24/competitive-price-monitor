import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/**
 * A small label for a state or a kind. The tone carries meaning, and the
 * words always say it too: colour is never the only signal.
 */
export const badgeVariants = cva(
  'inline-flex max-w-full shrink-0 items-center gap-1 rounded-full border font-medium whitespace-nowrap align-middle [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      tone: {
        neutral: 'border-border bg-muted text-muted-foreground',
        outline: 'border-border bg-transparent text-foreground',
        accent: 'border-primary/25 bg-primary/10 text-primary',
        info: 'border-info-border bg-info-bg text-info-text',
        success: 'border-success-border bg-success-bg text-success-text',
        warning: 'border-warning-border bg-warning-bg text-warning-text',
        danger: 'border-danger-border bg-danger-bg text-danger-text',
        simulated: 'border-dashed border-simulated-border bg-simulated-bg text-simulated-text',
      },
      size: {
        sm: 'px-1.5 py-px text-[0.6875rem] leading-4 [&_svg]:size-3',
        md: 'px-2 py-0.5 text-xs leading-4 [&_svg]:size-3.5',
      },
    },
    defaultVariants: { tone: 'neutral', size: 'md' },
  },
)

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>['tone']>

type BadgeProps = ComponentProps<'span'> & VariantProps<typeof badgeVariants>

export function Badge({ className, tone, size, ...props }: BadgeProps) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone, size }), className)} {...props} />
}

/** A dot of colour before a state's name: decorative, since the name says it. */
export function StatusDot({ tone, className }: Readonly<{ tone: BadgeTone; className?: string }>) {
  return <span aria-hidden="true" className={cn('inline-block size-1.5 shrink-0 rounded-full', DOT_TONES[tone], className)} />
}

const DOT_TONES: Readonly<Record<BadgeTone, string>> = {
  neutral: 'bg-muted-foreground/60',
  outline: 'bg-foreground/50',
  accent: 'bg-primary',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  simulated: 'bg-simulated',
}
