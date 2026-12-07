import { type AppEnv, loadEnv } from '@/config/env'
import { loadEnvFiles } from '@/config/load-env-files'
import { type DatabaseHandle, openDatabase } from '@/db/connection'
import { describeError } from '@/lib/logger'

const FAILURE = 1

type ScriptBody = (handle: DatabaseHandle, env: AppEnv) => string | Promise<string>

/** Shared wrapper for the command-line scripts: load config, open the database, report, close. */
export async function runScript(name: string, body: ScriptBody): Promise<void> {
  try {
    loadEnvFiles()
    const env = loadEnv()
    const handle = openDatabase(env.databasePath)
    try {
      process.stdout.write(`${name}: ${await body(handle, env)} (${env.databasePath})\n`)
    } finally {
      handle.close()
    }
  } catch (error) {
    const detail = describeError(error)
    process.stderr.write(`${name} failed: ${detail}\n`)
    // Exit outright: whatever failed may have left something running (a stage
    // that will not stop), and that must not keep a useless process alive.
    process.exit(FAILURE)
  }
}

/** An abort signal that fires on Ctrl-C or a termination request, for a clean shutdown. */
export function shutdownSignal(): AbortSignal {
  const controller = new AbortController()
  const stop = () => controller.abort()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  return controller.signal
}
