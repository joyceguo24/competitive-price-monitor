import 'server-only'
import { createLogger } from '@/lib/logger'

/** The web process's log: one JSON line per event on standard error. */
export const serverLog = createLogger((line) => process.stderr.write(line))
