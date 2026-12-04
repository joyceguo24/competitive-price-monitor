'use client'

import { LoaderCircle } from 'lucide-react'
import { useLinkStatus } from 'next/link'
import { cn } from '@/lib/utils'

type LinkPendingProps = Readonly<{
  /** `spinner` takes a fixed space inside the link; `bar` sits on the link's lower edge and takes none (the link must be `relative`). */
  variant?: 'spinner' | 'bar'
  className?: string
}>

/**
 * Shows, inside a link, that the page it leads to is on its way. It is always
 * rendered and only fades in, so nothing shifts, and the delay keeps a fast
 * navigation from flashing it.
 */
export function LinkPending({ variant = 'spinner', className }: LinkPendingProps) {
  const { pending } = useLinkStatus()
  // The animation only runs while pending: a pulse animates opacity itself, and would show a hidden hint.
  const shown = pending ? 'opacity-100 delay-150' : 'opacity-0'
  if (variant === 'bar') {
    return <span aria-hidden="true" className={cn('pointer-events-none absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary/70 transition-opacity', shown, pending && 'motion-safe:animate-pulse', className)} />
  }
  return <LoaderCircle aria-hidden="true" className={cn('size-3.5 shrink-0 transition-opacity', shown, pending && 'motion-safe:animate-spin', className)} />
}
