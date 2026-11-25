# Pricing Intelligence

A local tool that compares Lowe's battery prices with The Home Depot's and recommends price changes. Single user, runs on one laptop.

- What it must do: [`REQUIREMENTS.md`](REQUIREMENTS.md)
- How it is built, and the build order: the engineering design doc (linked from `REQUIREMENTS.md`)
- What the feasibility spike found: [`docs/spike/P0.0-findings.md`](docs/spike/P0.0-findings.md)

## Status

Build step P0.1 (foundation) is done: project scaffold, database schema, reference data and test setup. The dashboard and the job runner are the next step (P0.2).

## Setup

Requires Node 24 or newer.

```bash
npm install
cp .env.example .env.local   # optional: every value has a default
npm run setup                # creates data/pricing.db, applies migrations, loads reference data
npm run dev                  # http://localhost:3000
```

## Commands

| Command | What it does |
|---|---|
| `npm run setup` | Applies migrations, then loads the reference data. Safe to repeat. |
| `npm run db:migrate` | Applies the SQL migrations in `drizzle/`. |
| `npm run db:seed` | Loads retailers, categories, entry points and strategies. Running it twice changes nothing. |
| `npm run db:generate` | Generates a new migration after a schema change in `src/db/schema/`. |
| `npm run check` | Lint, type check, and unit and integration tests with coverage. |
| `npm run test:e2e` | Browser test of the dashboard against a throwaway database. Uses the installed Chrome. |

## Where data comes from

| Retailer | Source |
|---|---|
| The Home Depot | The SerpApi data API, store 6891 (Bronx Terminal). Needs `SERPAPI_KEY` in `.env.local`. |
| Lowe's | A price sheet entered by hand, using `data/lowes-batteries-template.csv`. |

No code in this repository reads lowes.com or homedepot.com. `data/simulated/` holds made-up Lowe's rows for development; see its README.

## Layout

| Path | Contents |
|---|---|
| `src/core/` | Pure logic: money in integer cents, barcodes, text, pricing settings. Imports nothing else from the app. |
| `src/config/` | Environment schema, tunable defaults, reference data. |
| `src/db/` | Schema, migrations check, connection, repositories, seed. |
| `src/app/` | The Next.js dashboard. |
| `drizzle/` | Generated SQL migrations. Committed. |
| `data/` | Database, raw responses, logs, imports. Not committed, except the template and `data/simulated/`. |
| `spike/` | Throwaway code and saved API responses from the feasibility spike. |
