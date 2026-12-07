import { runScript } from '../../scripts/run-script'

/** A script whose work fails while something it started is still running, as a stage that will not stop would be. */
const STILL_RUNNING_MS = 1_000

void runScript('fixture', async () => {
  setInterval(() => undefined, STILL_RUNNING_MS)
  throw new Error('the work failed')
})
