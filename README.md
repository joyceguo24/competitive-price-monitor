# Pricing Intelligence

A local tool that compares Lowe's battery prices with The Home Depot's and recommends price changes. Single user, runs on one laptop.

- What it must do: [`REQUIREMENTS.md`](REQUIREMENTS.md)
- How it is built, and the build order: the engineering design doc (linked from `REQUIREMENTS.md`)
- What the feasibility spike found: [`docs/spike/P0.0-findings.md`](docs/spike/P0.0-findings.md)

## Status

Build steps P0.1 (foundation) and P0.2 (dashboard and job runner) are done. The dashboard has all seven pages, and a pipeline run can be started, watched and cancelled. The four pipeline steps still run placeholder jobs that do no work: collecting real Home Depot prices is the next step (P0.3).

## Setup

Requires Node 24 or newer.

```bash
npm install
cp .env.example .env.local   # optional: every value has a default
npm run setup                # creates data/pricing.db, applies migrations, loads reference data
npm run dev                  # the dashboard and the worker together: http://127.0.0.1:3000
```

The app has two processes. The **dashboard** shows pages and queues work. The **worker** does the work, one job at a time. `npm run dev` starts both and stops both. If only the dashboard is running, a started run waits and the Pipeline page says the worker is not running.

Only one worker works at a time. The working one holds a lease in the database and renews it every 10 seconds; every write it makes to a job is refused once it no longer holds the lease. If the worker is killed, the next one to start puts the interrupted job back in the queue (three attempts, then the job fails). A job that runs longer than 30 minutes is stopped and failed.

The dashboard has no sign-in, so it listens on this computer only (`127.0.0.1`).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the dashboard and the worker together. Ctrl-C stops both. A worker that ends with an error is started again, up to five times. |
| `npm run dev:web` | The dashboard alone. |
| `npm run worker` | The worker alone. Only one works at a time; a second one stands by and takes over if the first stops. |
| `npm run pipeline:run -- batteries` | Starts one run for a category, works it to the end, and exits. For a scheduler. |
| `npm run setup` | Applies migrations, then loads the reference data. Safe to repeat. |
| `npm run db:migrate` | Applies the SQL migrations in `drizzle/`. |
| `npm run db:seed` | Loads retailers, categories, entry points and strategies. Running it twice changes nothing. |
| `npm run db:generate` | Generates a new migration after a schema change in `src/db/schema/`. |
| `npm run check` | Lint, type check, and unit and integration tests with coverage. |
| `npm run test:e2e` | Browser tests of the dashboard and the worker against a throwaway database. Uses the installed Chrome. |

## Where data comes from

| Retailer | Source |
|---|---|
| The Home Depot | The SerpApi data API, store 6891 (Bronx Terminal). Needs `SERPAPI_KEY` in `.env.local`. |
| Lowe's | A price sheet entered by hand, using `data/lowes-batteries-template.csv`. |

No code in this repository reads lowes.com or homedepot.com. `data/simulated/` holds made-up Lowe's rows for development; see its README.

## Layout

| Path | Contents |
|---|---|
| `src/core/` | Pure logic: money in integer cents, barcodes, text, pricing settings, the run plan and stepper status. Imports nothing else from the app. |
| `src/config/` | Environment schema, tunable defaults, reference data. |
| `src/db/` | Schema, migrations check, connection, repositories, seed, the job queue and the run state machine (`run-control.ts`). |
| `src/pipeline/` | The worker: job runner and stages. The stages are placeholders until P0.3 onward. |
| `src/app/` | The Next.js dashboard. Never imports `src/pipeline/`: it queues work by writing rows. |
| `scripts/` | Command-line entry points: migrate, seed, worker, one-shot run, and the combined dev command. |
| `drizzle/` | Generated SQL migrations. Committed. |
| `data/` | Database, raw responses, logs, imports. Not committed, except the template and `data/simulated/`. |
| `spike/` | Throwaway code and saved API responses from the feasibility spike. |
