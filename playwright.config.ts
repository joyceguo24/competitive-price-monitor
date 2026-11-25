import { defineConfig } from '@playwright/test'

const PORT = 3210
const BASE_URL = `http://127.0.0.1:${PORT}`
const E2E_DATA_DIR = 'data/e2e'
const E2E_DATABASE = `${E2E_DATA_DIR}/pricing-e2e.db`
const E2E_REPLAY_DIR = 'tests/fixtures/replay/homedepot'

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
    env: { DATABASE_PATH: E2E_DATABASE, DATA_DIR: E2E_DATA_DIR, ACQUIRE_REPLAY_DIR: E2E_REPLAY_DIR, SERPAPI_KEY: '' },
  },
})
