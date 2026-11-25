import { defineConfig } from 'drizzle-kit'

// Migrations are generated SQL files committed to the repo and applied by
// `npm run db:migrate`. The schema is never pushed directly.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema/index.ts',
  out: './drizzle',
})
