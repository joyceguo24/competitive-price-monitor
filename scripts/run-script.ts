import { type AppEnv, loadEnv } from '@/config/env'
import { loadEnvFiles } from '@/config/load-env-files'
import { type DatabaseHandle, openDatabase } from '@/db/connection'

/** Shared wrapper for the command-line scripts: load config, open the database, report, close. */
export function runScript(name: string, body: (handle: DatabaseHandle, env: AppEnv) => string): void {
  try {
    loadEnvFiles()
    const env = loadEnv()
    const handle = openDatabase(env.databasePath)
    try {
      process.stdout.write(`${name}: ${body(handle, env)} (${env.databasePath})\n`)
    } finally {
      handle.close()
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'unknown error'
    process.stderr.write(`${name} failed: ${detail}\n`)
    process.exitCode = 1
  }
}
