'use client'

import { LoaderCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import type { RunActivity } from '@/db/queries/run-detail'
import type { ApiResponse } from '@/lib/api-response'

async function fetchMark(runId: number, signal: AbortSignal): Promise<string> {
  const response = await fetch(`/api/runs/${runId}/activity`, { signal, cache: 'no-store' })
  const body = (await response.json()) as ApiResponse<RunActivity>
  if (!body.success || body.data === undefined) throw new Error(body.error ?? 'The run could not be read')
  return body.data.mark
}

type Props = Readonly<{ runId: number; activity: RunActivity; pollMs: number }>

/**
 * Keeps a run's page current. Every `pollMs` it asks a small endpoint for the
 * run's mark, and only when that differs from the one the page was rendered
 * with does it ask the server for the page again. The page passes a short
 * interval while a job of the run is waiting or working and a long one
 * otherwise: a job can be added to a run that has already ended (parsing or
 * normalizing again, from the command line), and only asking can show it.
 *
 * Each question waits for the answer to the one before, a hidden tab asks
 * nothing, and a server that is stopped only makes a question fail: the page
 * stays as it is and asks again when the server is back.
 */
export function RunAutoRefresh({ runId, activity, pollMs }: Props) {
  const router = useRouter()
  const { mark, isBusy } = activity

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = (): void => {
      if (document.hidden) {
        timer = setTimeout(ask, pollMs)
        return
      }
      fetchMark(runId, controller.signal)
        .then((latest) => {
          if (latest !== mark) router.refresh()
        })
        .catch(() => undefined)
        .finally(() => {
          if (!controller.signal.aborted) timer = setTimeout(ask, pollMs)
        })
    }
    timer = setTimeout(ask, pollMs)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [router, runId, mark, pollMs])

  if (!isBusy) return null
  return (
    <p className="flex items-center gap-1.5 text-sm text-info-text">
      <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
      A job of this run is waiting or working. This page updates by itself.
    </p>
  )
}
