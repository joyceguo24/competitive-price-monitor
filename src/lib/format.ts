const SECOND_MS = 1_000
const MINUTE_S = 60
const HOUR_S = 3_600

/** "under 1s", "8s", "2m 05s", "1h 03m". Null when there is nothing to show yet. */
export function formatDuration(ms: number | null): string | null {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return null
  if (ms < SECOND_MS) return 'under 1s'
  const totalSeconds = Math.floor(ms / SECOND_MS)
  if (totalSeconds < MINUTE_S) return `${totalSeconds}s`
  const pad = (value: number) => String(value).padStart(2, '0')
  if (totalSeconds < HOUR_S) return `${Math.floor(totalSeconds / MINUTE_S)}m ${pad(totalSeconds % MINUTE_S)}s`
  return `${Math.floor(totalSeconds / HOUR_S)}h ${pad(Math.floor((totalSeconds % HOUR_S) / MINUTE_S))}m`
}

// A fixed locale, so the server and the browser always render the same text.
const dateTimeFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' })

// Hand-entered prices carry a date and no time; they are stored at noon UTC, so UTC gives the date that was typed.
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })

/** The calendar date of a moment that stands for a whole day. */
export function formatDate(epochMs: number): string {
  return dateFormat.format(new Date(epochMs))
}

export function formatDateTime(epochMs: number): string {
  return dateTimeFormat.format(new Date(epochMs))
}
