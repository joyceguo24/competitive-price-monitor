import { defineConfig } from '@playwright/test'

const PORT = 3210
const BASE_URL = `http://127.0.0.1:${PORT}`
const E2E_DATA_DIR = 'data/e2e'
const E2E_DATABASE = `${E2E_DATA_DIR}/pricing-e2e.db`
/** Each retailer answers from its own folder under this one, named by its slug. */
const E2E_REPLAY_DIR = 'tests/fixtures/replay'
const E2E_LOWES_STORE = '1234'
/**
 * How long each saved response takes to arrive. A live call takes about that long; with no wait at all
 * a replayed run ends before the page's first two-second look at it, and before a cancel can land.
 */
const E2E_REPLAY_DELAY_MS = '1500'

/**
 * Dashboard end-to-end tests. They run the app against a freshly migrated and
 * seeded throwaway database and never touch a retailer site or a data API.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: BASE_URL,
    // The installed Chrome, so no browser download is needed.
    channel: 'chrome',
    trace: 'retain-on-failure',
  },
  webServer: {
    // The web app and the worker together, exactly as the dev command starts them.
    command: `rm -rf ${E2E_DATA_DIR} && npm run setup && npm run dev -- --port ${PORT}`,
    url: BASE_URL,
    reuseExistingServer: false,
    // Ask politely, so the worker hands back its job and gives up its lease.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    timeout: 120_000,
    // Collection answers from saved responses, and the key is blanked: these tests cannot reach the live data API.
    // The Lowe's store is a made-up number: the price sheets these tests import are written by the tests themselves.
    env: {
      DATABASE_PATH: E2E_DATABASE,
      DATA_DIR: E2E_DATA_DIR,
      ACQUIRE_REPLAY_DIR: E2E_REPLAY_DIR,
      ACQUIRE_REPLAY_DELAY_MS: E2E_REPLAY_DELAY_MS,
      SERPAPI_KEY: '',
      // Blank too: the match step then adjudicates nothing, so no test can reach the Claude API either.
      ANTHROPIC_API_KEY: '',
      LOWES_STORE_NUMBER: E2E_LOWES_STORE,
      LOWES_IMPORT_SOURCE: 'folder',
      // The browser tests were written for hand-entered sheets as ours, against Home Depot's Bronx store.
      SELF_RETAILER: 'lowes',
    },
  },
})
