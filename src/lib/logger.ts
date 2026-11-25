/**
 * Structured one-line-per-event logging for the worker and the scripts. The
 * caller supplies where lines go, so tests capture them and nothing writes to
 * the console directly.
 */

export type LogLevel = 'info' | 'warn' | 'error'
export type LogFields = Readonly<Record<string, string | number | boolean | null>>

export type Logger = Readonly<{
  info: (event: string, fields?: LogFields) => void
  warn: (event: string, fields?: LogFields) => void
  error: (event: string, fields?: LogFields) => void
}>

export function createLogger(write: (line: string) => void, now: () => number = Date.now): Logger {
  const emit = (level: LogLevel) => (event: string, fields: LogFields = {}) => {
    // Fields come first so they can never replace the three reserved keys.
    write(`${JSON.stringify({ ...fields, time: new Date(now()).toISOString(), level, event })}\n`)
  }
  return Object.freeze({ info: emit('info'), warn: emit('warn'), error: emit('error') })
}

export const silentLogger: Logger = createLogger(() => undefined)

const REDACTED = '[redacted]'
/** Environment variables whose values must never appear in a log line, the database or a page. */
const SECRET_ENV_NAMES = ['SERPAPI_KEY', 'ANTHROPIC_API_KEY'] as const
/** A key passed in a URL, as a failed request's error message may quote it. */
const SECRET_PARAMETER = /\b(api_key|apikey|key|token|access_token)=[^&\s"']+/gi

/** Removes anything that looks like a credential from text that is about to be stored or shown. */
export function redactSecrets(text: string, env: Readonly<Record<string, string | undefined>> = process.env): string {
  return redactSecretValues(text.replace(SECRET_PARAMETER, `$1=${REDACTED}`), env)
}

/**
 * Removes only the configured credentials themselves. For text a person typed,
 * such as a price sheet, where `key=` in a link or a title is ordinary content
 * and must be kept exactly as it was saved.
 */
export function redactSecretValues(text: string, env: Readonly<Record<string, string | undefined>> = process.env): string {
  return SECRET_ENV_NAMES.reduce((result, name) => {
    const value = env[name]?.trim()
    return value === undefined || value === '' ? result : result.replaceAll(value, REDACTED)
  }, text)
}

/** A short, single-line description of anything thrown, with credentials removed. */
export function describeError(error: unknown): string {
  return error instanceof Error ? redactSecrets(`${error.name}: ${error.message}`) : 'Unknown error'
}
