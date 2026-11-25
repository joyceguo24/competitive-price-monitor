'use client'

import { useActionState } from 'react'
import { Button } from '@/components/ui/button'
import { IDLE_ACTION_STATE } from '../_pipeline/types'
import { setCategoryActiveAction, setCategoryPriorityAction } from './actions'

type ControlProps = Readonly<{ id: number; name: string }>

export function ActiveToggle({ id, name, isActive }: ControlProps & Readonly<{ isActive: boolean }>) {
  const [state, action, isPending] = useActionState(setCategoryActiveAction, IDLE_ACTION_STATE)
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="isActive" value={String(!isActive)} />
      <Button
        type="submit"
        size="sm"
        variant={isActive ? 'default' : 'outline'}
        role="switch"
        aria-checked={isActive}
        aria-label={`${name} active`}
        disabled={isPending}
      >
        {isActive ? 'On' : 'Off'}
      </Button>
      {!state.ok && (
        <span role="alert" className="text-xs text-destructive">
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
        className="h-7 w-16 rounded-md border bg-background px-2 text-sm tabular-nums"
      />
      <Button type="submit" size="sm" variant="outline" disabled={isPending}>
        Save
      </Button>
      {state.message !== null && (
        <span role={state.ok ? 'status' : 'alert'} className={state.ok ? 'text-xs text-muted-foreground' : 'text-xs text-destructive'}>
          {state.message}
        </span>
      )}
    </form>
  )
}
