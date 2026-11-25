import { defineConfig } from '@playwright/test'

const PORT = 3210
const BASE_URL = `http://127.0.0.1:${PORT}`
const E2E_DATABASE = 'data/e2e/pricing-e2e.db'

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
    command: `rm -rf data/e2e && npm run setup && npx next dev --port ${PORT} --hostname 127.0.0.1`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { DATABASE_PATH: E2E_DATABASE },
  },
})
