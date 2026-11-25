import type { Source } from '@/acquire/source'
import type { RemoteAllowance } from '@/core/sources/call-budget'
import type { Retailer } from '@/db/repositories/retailers'

/** What the acquire stage needs from whoever supplies a retailer's data. */
export type AcquireProvider = Readonly<{
  source: Source
  /** What the provider's account says is left, or null when it cannot say (saved responses). */
  fetchAllowance: ((signal: AbortSignal) => Promise<RemoteAllowance>) | null
  /** Minimum gap between two calls. */
  minDelayMs: number
}>

/** Returns null when the retailer's provider is not configured (no API key). */
export type ConnectProvider = (retailer: Retailer) => AcquireProvider | null
