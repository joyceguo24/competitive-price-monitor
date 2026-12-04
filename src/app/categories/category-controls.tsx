'use client'

import { Check, LoaderCircle } from 'lucide-react'
import { useActionState } from 'react'
import { Button } from '@/components/ui/button'
import { controlClass } from '@/components/ui/form-field'
import { cn } from '@/lib/utils'
import { IDLE_ACTION_STATE } from '../_pipeline/types'
import { setCategoryActiveAction, setCategoryPriorityAction } from './actions'

type ControlProps = Readonly<{ id: number; name: string }>

/** A switch that is a form: each press stores the opposite state, and the page shows what was stored. */
export function ActiveToggle({ id, name, isActive }: ControlProps & Readonly<{ isActive: boolean }>) {
  const [state, action, isPending] = useActionState(setCategoryActiveAction, IDLE_ACTION_STATE)
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="isActive" value={String(!isActive)} />
      <button
        type="submit"
        role="switch"
        aria-checked={isActive}
        aria-label={`${name} active`}
        disabled={isPending}
        className="group inline-flex items-center gap-2 text-[0.8125rem] font-medium disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {/* A square box, ticked when on: the switch reads as a setting of a list, not as a phone's toggle. */}
        <span
          aria-hidden="true"
          className={cn('inline-flex size-4 shrink-0 items-center justify-center border transition-colors', isActive ? 'border-us bg-us text-us-foreground' : 'border-input bg-card group-hover:border-foreground/60')}
        >
          {isActive ? <Check className="size-3" strokeWidth={3.5} /> : null}
        </span>
        <span aria-hidden="true" className={cn('w-6 text-left', isActive ? 'text-foreground' : 'text-muted-foreground')}>
          {isActive ? 'On' : 'Off'}
        </span>
        {isPending ? <LoaderCircle aria-hidden="true" className="size-3.5 text-muted-foreground motion-safe:animate-spin" /> : null}
      </button>
      {!state.ok && (
        <span role="alert" className="text-xs font-medium text-danger-text">
          {state.message}
        </span>
      )}
    </form>
  )
}

export function PriorityForm({ id, name, priority }: ControlProps & Readonly<{ priority: number }>) {
  const [state, action, isPending] = useActionState(setCategoryPriorityAction, IDLE_ACTION_STATE)
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input
        // Remount after a save so the box shows the stored value.
        key={priority}
        name="priority"
        type="number"
        inputMode="numeric"
        min={0}
        max={999}
        step={1}
        required
        defaultValue={priority}
        aria-label={`${name} priority`}
        className={cn(controlClass, 'h-8 w-18 tabular-nums')}
      />
      <Button type="submit" size="sm" variant="outline" disabled={isPending}>
        {isPending ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" data-icon="inline-start" /> : null}
        Save
      </Button>
      {state.message !== null && (
        <span role={state.ok ? 'status' : 'alert'} className={state.ok ? 'text-xs text-success-text' : 'text-xs font-medium text-danger-text'}>
          {state.message}
        </span>
      )}
    </form>
  )
}
