import { existsSync } from 'node:fs'
import path from 'node:path'

/**
 * Next.js loads `.env.local` for the web app by itself. The worker and the
 * command-line scripts are plain Node processes and call this first, so both
 * processes validate the same values. Variables already set in the shell win.
 */

export const ENV_FILES: readonly string[] = ['.env.local', '.env']

export function loadEnvFiles(directory: string = process.cwd()): readonly string[] {
  return ENV_FILES.map((name) => path.join(directory, name)).filter((file) => {
    if (!existsSync(file)) return false
    process.loadEnvFile(file)
    return true
  })
}
