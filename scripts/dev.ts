import { type ChildProcess, spawn } from 'node:child_process'

/**
 * Starts the web app and the worker together and stops both together.
 * Extra arguments go to the web app:  npm run dev -- --port 3001
 *
 * The app has no sign-in, so it listens on this computer only.
 *
 * A worker that ends with an error is started again, a limited number of
 * times: the worker ends itself on purpose when a job will not stop, and
 * that must not take the dashboard down with it.
 */

// Longer than the worker's heartbeat, so it can always hand its job back before being killed.
const STOP_GRACE_MS = 12_000
const WORKER_RESTART_DELAY_MS = 1_000
const MAX_WORKER_RESTARTS = 5
const SUCCESS = 0
const FAILURE = 1
const LOCAL_ONLY = ['--hostname', '127.0.0.1'] as const
/** Flags that could expose the app, or a debugger, beyond this computer. */
const REFUSED_FLAG = /^(?:--hostname|-H|--inspect)/

const webArgs = process.argv.slice(2)
if (webArgs.some((arg) => REFUSED_FLAG.test(arg))) {
  process.stderr.write('dev: the dashboard has no sign-in and only listens on 127.0.0.1; --hostname and --inspect are not accepted.\n')
  process.exit(FAILURE)
}

const start = (name: string, args: readonly string[]): ChildProcess => {
  const child = spawn('npx', [...args], { stdio: 'inherit' })
  child.on('error', (error) => {
    process.stderr.write(`dev: could not start ${name}: ${error.message}\n`)
  })
  return child
}

const isRunning = (child: ChildProcess): boolean => child.exitCode === null && child.signalCode === null

const web = start('web', ['next', 'dev', ...webArgs, ...LOCAL_ONLY])
let worker: ChildProcess
let workerRestarts = 0
let stopping = false

const stopAll = (exitCode: number): void => {
  if (stopping) return
  stopping = true
  process.exitCode = exitCode
  const alive = [web, worker].filter(isRunning)
  alive.forEach((child) => child.kill('SIGTERM'))
  // A child that ignores the request is killed so the terminal is never left hanging.
  setTimeout(() => alive.forEach((child) => child.kill('SIGKILL')), STOP_GRACE_MS).unref()
}

const onWorkerExit = (code: number | null): void => {
  if (stopping) return
  if (code === SUCCESS) return stopAll(SUCCESS)
  if (workerRestarts >= MAX_WORKER_RESTARTS) {
    process.stderr.write(`dev: the worker failed ${workerRestarts + 1} times; stopping.\n`)
    return stopAll(FAILURE)
  }
  workerRestarts += 1
  process.stderr.write(`dev: the worker stopped with an error; starting it again (${workerRestarts} of ${MAX_WORKER_RESTARTS}).\n`)
  setTimeout(() => {
    if (!stopping) worker = startWorker()
  }, WORKER_RESTART_DELAY_MS)
}

function startWorker(): ChildProcess {
  const child = start('worker', ['tsx', 'scripts/worker.ts'])
  child.on('exit', onWorkerExit)
  return child
}

worker = startWorker()
// Without the web app there is nothing to look at: stop the worker too.
web.on('exit', (code) => stopAll(code === SUCCESS || code === null ? SUCCESS : FAILURE))
process.on('SIGINT', () => stopAll(SUCCESS))
process.on('SIGTERM', () => stopAll(SUCCESS))
