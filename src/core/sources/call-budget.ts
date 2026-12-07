/**
 * How many calls a job may still make (design doc 5.5). The plan has a
 * monthly quota and an hourly ceiling; what we counted ourselves and what the
 * provider's account reports are both limits, and the smallest one wins.
 */

export type LocalUsage = Readonly<{
  monthlyBudget: number
  usedThisMonth: number
  hourlyLimit: number
  usedThisHour: number
}>

/** What the provider's account says, when it could be asked. */
export type RemoteAllowance = Readonly<{ searchesLeft: number; hourlyLeft: number | null }>

export function availableCalls(local: LocalUsage, remote: RemoteAllowance | null): number {
  const limits = [
    local.monthlyBudget - local.usedThisMonth,
    local.hourlyLimit - local.usedThisHour,
    ...(remote === null ? [] : [remote.searchesLeft, ...(remote.hourlyLeft === null ? [] : [remote.hourlyLeft])]),
  ]
  return Math.max(0, Math.min(...limits))
}

/** The first millisecond of the UTC calendar month that contains `now`. */
export function startOfUtcMonth(now: number): number {
  const date = new Date(now)
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
}
