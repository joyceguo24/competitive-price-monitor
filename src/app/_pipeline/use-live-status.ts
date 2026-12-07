'use client'

import { useEffect, useState } from 'react'
import type { ApiResponse } from '@/lib/api-response'
import { type DashboardStatus, STATUS_ENDPOINT } from './types'

type LiveStatus = Readonly<{ status: DashboardStatus; pollError: string | null }>

const POLL_FAILED = 'The status could not be refreshed. Trying again.'

async function fetchStatus(category: string, signal: AbortSignal): Promise<DashboardStatus> {
  const response = await fetch(`${STATUS_ENDPOINT}?category=${encodeURIComponent(category)}`, {
    signal,
    cache: 'no-store',
  })
  const body = (await response.json()) as ApiResponse<DashboardStatus>
  if (!body.success || body.data === undefined) throw new Error(body.error ?? POLL_FAILED)
  return body.data
}

/**
 * The reading to show: the polled one when it is newer than the server's and
 * of the same category. An answer for the category shown before a switch can
 * land after the page for the next one: it is never shown there.
 */
const newestOf = (initial: DashboardStatus, polled: DashboardStatus | null): DashboardStatus =>
  polled !== null && polled.category.slug === initial.category.slug && polled.asOf > initial.asOf ? polled : initial

/**
 * Keeps the pipeline status current. While a run is in progress it asks the
 * status endpoint again after each answer, for the category the page shows;
 * once the run ends it stops. A server re-render (after Start or Cancel)
 * supplies a newer `initial`, which takes over because the newest reading
 * always wins.
 */
export function useLiveStatus(initial: DashboardStatus, pollMs: number): LiveStatus {
  const [polled, setPolled] = useState<DashboardStatus | null>(null)
  const [pollError, setPollError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const status = newestOf(initial, polled)
  const { isActive, asOf } = status
  const category = status.category.slug

  useEffect(() => {
    if (!isActive) return undefined
    const controller = new AbortController()
    const timer = setTimeout(() => {
      fetchStatus(category, controller.signal)
        .then((next) => {
          setPolled(next)
          setPollError(null)
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setPollError(POLL_FAILED)
          setRetry((count) => count + 1)
        })
    }, pollMs)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [isActive, asOf, category, pollMs, retry])

  return { status, pollError: isActive ? pollError : null }
}
