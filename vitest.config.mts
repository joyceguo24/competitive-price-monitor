import path from 'node:path'
import { defineConfig } from 'vitest/config'

const GLOBAL_THRESHOLD = 80
const CORE_THRESHOLD = 95

const threshold = (value: number) => ({
  statements: value,
  branches: value,
  functions: value,
  lines: value,
})

export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/core/**/*.ts', 'src/config/**/*.ts', 'src/db/**/*.ts'],
      // Table definitions are declarative and are exercised through the real
      // migrations in the integration tests; the web connection needs Next.js.
      exclude: [
        '**/*.test.ts',
        '**/index.ts',
        'src/db/web-connection.ts',
        'src/db/schema/catalog.ts',
        'src/db/schema/observations.ts',
        'src/db/schema/pricing.ts',
        'src/db/schema/runs.ts',
      ],
      thresholds: {
        ...threshold(GLOBAL_THRESHOLD),
        'src/core/**/*.ts': threshold(CORE_THRESHOLD),
      },
    },
  },
})
