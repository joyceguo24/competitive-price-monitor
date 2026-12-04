'use client'

import { AlertDialog } from '@base-ui/react/alert-dialog'
import { LoaderCircle, Play } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { buttonVariants } from '@/components/ui/button'
import { Callout } from '@/components/ui/callout'
import { cn } from '@/lib/utils'
import type { PriceSource } from '@/db/queries/pipeline-status'
import { type CallFacts, callFactsText } from './call-facts-text'
import { collectingText, spendsPaidCalls } from './sources-text'
import { RUN_HEADING_ID } from './types'

type StartRunDialogProps = Readonly<{
  /** "Start run" before the first run, "Start new run" after. */
  label: string
  categoryName: string
  /** The form that starts the run. The dialog's button submits it from outside, through the `form` attribute. */
  formId: string
  isDisabled: boolean
  isPending: boolean
  workerRunning: boolean
  calls: CallFacts
  /** The retailers the run collects from, ours first. */
  sources: readonly PriceSource[]
}>

/**
 * Starting a run calls the data API, which spends paid calls from a monthly
 * allowance, so the button asks once before it does. The dialog says what a
 * run does and costs, and that it waits when no worker is running. Without
 * scripts the button does nothing: this is a tool for one laptop's browser.
 */
export function StartRunDialog({ label, categoryName, formId, isDisabled, isPending, workerRunning, calls, sources }: StartRunDialogProps) {
  const [isOpen, setIsOpen] = useState(false)
  // Whether this opening of the dialog started the run: the button that opened it is then gone, so the focus goes to the run instead.
  const startedRef = useRef(false)
  // A page that is left is kept, hidden, to come back to: the dialog must not be open over it then.
  useLayoutEffect(() => () => setIsOpen(false), [])
  const onOpenChange = (open: boolean): void => {
    if (open) startedRef.current = false
    setIsOpen(open)
  }
  const start = (): void => {
    startedRef.current = true
    setIsOpen(false)
  }
  const afterClose = (): HTMLElement | boolean => (startedRef.current ? (document.getElementById(RUN_HEADING_ID) ?? true) : true)
  return (
    <AlertDialog.Root open={isOpen} onOpenChange={onOpenChange}>
      <AlertDialog.Trigger disabled={isDisabled || isPending} aria-busy={isPending || undefined} className={buttonVariants({ size: 'lg' })}>
        {isPending ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" data-icon="inline-start" /> : <Play aria-hidden="true" data-icon="inline-start" />}
        {label}
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-black/40 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 dark:bg-black/60" />
        <AlertDialog.Popup
          finalFocus={afterClose}
          className="fixed top-1/2 left-1/2 z-50 flex w-[28rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-xl border bg-popover p-5 text-popover-foreground shadow-2xl outline-none transition-[scale,opacity] duration-150 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
          <div className="flex flex-col gap-1.5">
            <AlertDialog.Title className="text-base font-semibold">Start a new run for {categoryName}?</AlertDialog.Title>
            <AlertDialog.Description className="text-sm text-pretty text-muted-foreground">
              The run {collectingText(sources)}, then matches, compares and recommends.{spendsPaidCalls(sources) ? ' The data API calls are paid for.' : ''}
            </AlertDialog.Description>
          </div>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            <li>{callFactsText(calls)}</li>
            <li>Calls already made stay spent if you cancel the run.</li>
          </ul>
          {workerRunning ? null : (
            <Callout tone="warning">
              <p>The background worker is not running, so the run will wait until it starts.</p>
            </Callout>
          )}
          {/* The safe answer comes first, on screen as in the order of the keyboard, and has the focus when the dialog opens. */}
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <AlertDialog.Close className={buttonVariants({ variant: 'outline', size: 'lg' })}>Not now</AlertDialog.Close>
            <button type="submit" form={formId} onClick={start} className={cn(buttonVariants({ size: 'lg' }))}>
              <Play aria-hidden="true" data-icon="inline-start" />
              Start the run
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
