import { FlaskConical } from 'lucide-react'
import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { Callout } from '@/components/ui/callout'
import { cn } from '@/lib/utils'

/** Marks a value that rests on made-up data. Its only text is "Simulated", so it reads with the value it follows. */
export function SimulatedBadge({ className }: Readonly<{ className?: string }>) {
  return (
    <Badge tone="simulated" size="sm" className={cn('ml-1.5', className)}>
      <FlaskConical aria-hidden="true" />
      Simulated
    </Badge>
  )
}

/** A notice that what follows rests on made-up data. */
export function SimulatedNote({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <Callout tone="simulated" role="note">
      <p className="text-pretty">{children}</p>
    </Callout>
  )
}

/** "all 77", "12 of the 77": how many of our products in a comparison carry made-up prices. */
export function simulatedShareText(simulated: number, total: number): string {
  return simulated >= total ? `all ${total}` : `${simulated} of the ${total}`
}
