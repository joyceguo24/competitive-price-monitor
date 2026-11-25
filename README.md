# Pricing Intelligence

A local tool that compares Lowe's battery prices with The Home Depot's and recommends price changes. Single user, runs on one laptop.

- What it must do: [`REQUIREMENTS.md`](REQUIREMENTS.md)
- How it is built, and the build order: the engineering design doc (linked from `REQUIREMENTS.md`)
- What the feasibility spike found: [`docs/spike/P0.0-findings.md`](docs/spike/P0.0-findings.md)

## Status

Build steps P0.1 (foundation), P0.2 (dashboard and job runner) and P0.3 (collecting Home Depot prices) are done. The dashboard has all seven pages, a pipeline run can be started, watched and cancelled, and the Products page lists what was collected. The first real run (24 November 2026) made 45 calls, all answered for store 6891, and wrote 455 products and 480 price observations.

Collecting and parsing Home Depot are real. The Lowe's steps and the later steps (normalize, match, compare, recommend) still run placeholder jobs that do no work: importing the Lowe's price sheet is the next step (P0.4).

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

## Collecting Home Depot prices

Collection needs a SerpApi key in `.env.local` (`SERPAPI_KEY=`). Without one, the Home Depot collection job fails with `missing_api_key` and nothing is called.

One run makes about 20 search calls (one "batteries" search, 24 products a page, paged to the end) and up to 25 product calls for items that have never had one. The remaining product calls are made by later runs.

| Rule | What happens |
|---|---|
| Store | Every call is pinned to store 6891. A response for any other store stops the job as `wrong_store` and nothing from it is used. |
| Budget | The job counts its calls for the calendar month and asks SerpApi what the account has left. If a run needs more than is left, it does not start: the job ends as `budget_exhausted` and the run waits for a decision. |
| Pacing | At least 2 seconds between calls, and under 50 calls an hour. |
| Resume | Every response is saved under `data/raw/` before it is used. A run that was interrupted continues from the calls already saved and never repeats one. |
| Failures | A timeout or server error is retried twice. If at least 9 search pages in 10 and 9 calls in 10 succeeded, the run continues with a warning; otherwise it stops for a decision. A search stops after three failed pages in a row, and no product calls are spent on a run that lacks its search pages. |
| Parser check | If fewer than 9 products in 10 can be read, or more than 1 in 5 comes without a price, the job fails as `parser_drift` and writes nothing. |
| Stock | When store 6891 has none, Home Depot reports a nearby store's stock instead. That is recorded as out of stock at store 6891, not as in stock. If most product responses in a run report another store's stock for products the search shows at store 6891, the job fails as `wrong_store`. |
| Delisting | A product missing from two complete searches in a row is marked delisted. A search that was cut short, came back empty or held an unreadable product delists nothing, and a change that would delist more than 1 active product in 5 at once is held back and reported. |
| Re-parsing | Every response is kept, so a run can be parsed again without a new call. Parsing an older run again never overwrites newer values. |

The Lowe's steps are still placeholders until the price-sheet import is built (P0.4).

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
| `npm run test:e2e` | Browser tests of the dashboard and the worker against a throwaway database. Uses the installed Chrome. Collection answers from saved responses in `tests/fixtures/replay/`; no test can reach the live API. |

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
| `src/db/` | Schema, migrations check, connection, repositories, page queries, seed, the job queue and the run state machine (`run-control.ts`). |
| `src/acquire/` | Where raw responses come from: the SerpApi client, a replay source that answers from saved responses, and the archive under `data/raw/`. |
| `src/extract/` | Pure parsers: response text in, typed products and prices out. No network, no database. |
| `src/pipeline/` | The worker: job runner and stages. Collecting and parsing Home Depot are real (`stages/`); the later stages are placeholders until P0.5 onward. |
| `src/app/` | The Next.js dashboard. Never imports `src/pipeline/`: it queues work by writing rows. |
| `scripts/` | Command-line entry points: migrate, seed, worker, one-shot run, and the combined dev command. |
| `drizzle/` | Generated SQL migrations. Committed. |
| `data/` | Database, raw responses, logs, imports. Not committed, except the template and `data/simulated/`. |
| `spike/` | Throwaway code and saved API responses from the feasibility spike. |
