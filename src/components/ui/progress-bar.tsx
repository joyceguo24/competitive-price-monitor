import { shareOf } from '@/lib/ui/proportion'
import { cn } from '@/lib/utils'

const TONES = {
  accent: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  muted: 'bg-muted-foreground/50',
} as const

type ProgressBarProps = Readonly<{
  value: number
  max: number
  /** What is measured, read out with the figures. */
  label: string
  tone?: keyof typeof TONES
  className?: string
}>

/** A thin bar for "3 of 6 done". The figures are given in words elsewhere too: the bar only shows their proportion. */
export function ProgressBar({ value, max, label, tone = 'accent', className }: ProgressBarProps) {
  const percent = shareOf(value, max)
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.max(max, 0)}
      aria-valuenow={Math.min(Math.max(value, 0), Math.max(max, 0))}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-muted', className)}
    >
      <div className={cn('h-full rounded-full transition-[width] duration-500 ease-out', TONES[tone])} style={{ width: `${percent}%` }} />
    </div>
  )
}
