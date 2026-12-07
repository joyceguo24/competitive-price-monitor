<div align="center">

# Competitive Price Monitor

**Track a competitor's shelf prices, match the same products across brands and pack sizes, and get explainable price recommendations.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D24-339933?logo=node.js&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=next.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-Drizzle_ORM-003B57?logo=sqlite&logoColor=white)

[Quick start](#quick-start) · [How it works](#how-it-works) · [Screenshots](#screenshots) · [Guide](docs/GUIDE.md)

</div>

![The Compare page: price index, win rate, coverage and matches against The Home Depot](docs/images/compare.png)

> [!NOTE]
> This is an independent personal research project. It is not affiliated with, endorsed by or commissioned by Fleet Farm or The Home Depot. The tool reads only publicly available product pages, follows `robots.txt` and waits 5 seconds between requests. Costs and sales volumes are simulated, so every recommendation is illustrative and does not reflect either company's pricing.

## What it does

The tool takes the seat of a retailer's pricing team. "Our" prices are **Fleet Farm's** public online prices; the competitor is **The Home Depot**, store 4928 in East Appleton, Wisconsin. Each run:

- **Collects prices** from Fleet Farm's own product pages (politely, within `robots.txt`) and from Home Depot through the SerpApi data API, saving every raw response so a run can be parsed again without a new request.
- **Normalizes products** into typed attributes (brand, line, size, chemistry, pack count) from specification tables, model numbers and titles. Nothing is guessed: an unknown value stays unknown.
- **Matches products** across the two retailers by barcode, model number or attributes, as the same item, another pack size, or a comparable product of another brand. Doubtful pairs go to a review queue, with the evidence side by side.
- **Compares prices** per unit for our pack size, with a price index, win rate and coverage, and marks promotions, stock gaps and outlier prices.
- **Recommends changes** under each pricing strategy (*Match*, *Beat by 5%*), within a margin floor and a cap on how far a price moves, and explains every cut, rise or hold.

Four categories are set up: **batteries**, **trash bags**, **light bulbs** and **power tools**, each with its own reading and matching profile.

On real prices collected on 4 December 2026, 63 of Fleet Farm's 140 batteries were compared with Home Depot's: Fleet Farm was cheaper on 40, with a price index of 90.4 (100 is parity).

## How it works

```mermaid
flowchart LR
    FF["Fleet Farm<br/>product pages"] --> C
    HD["Home Depot<br/>via SerpApi"] --> C
    subgraph Run["One pipeline run (a background worker, one job at a time)"]
        C[Collect] --> E[Extract] --> N[Normalize] --> M[Match] --> K["Costs<br/>(simulated)"] --> P[Compare] --> R[Recommend]
    end
    M -.->|pairs the rules cannot settle| Q["Review queue<br/>(a person decides)"]
    Q -.-> M
    R --> D["Dashboard<br/>(Next.js)"]
```

Matching runs these rules, strongest first:

| Rule | Evidence | Result |
|---|---|---|
| R1 | Same barcode | Same item |
| R2 | Same brand and model number | Same item |
| R3 | Same brand, line, size, chemistry and pack count | Same item |
| R4 | As R3, different pack count | Another pack size |
| R5 | Same brand, size and chemistry, line unknown | Sent to review |
| R6, R7 | Another brand, same size and chemistry | Comparable (shown, never moves a price) |

Only a same-item match moves a price. A Claude-based **adjudicator** for R5 pairs is built and tested against a stand-in client, with stored answers, a per-run budget and checks on every answer, but no API client is connected yet, so those pairs wait for a person. Details of every step are in the [Guide](docs/GUIDE.md).

## Screenshots

All screenshots show real prices collected on 4 December 2026. Costs and weekly sales are simulated and marked as such on every page.

### Pipeline and categories

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/pipeline.png" alt="The Pipeline page" width="100%">
      <br><sub><b>Pipeline.</b> Start a run, follow its five steps, and see the latest price index, win rate, price changes and pairs waiting for review.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/categories.png" alt="The Categories page" width="100%">
      <br><sub><b>Categories.</b> Who is compared with whom, where each retailer's prices come from, and which categories each run collects, in order.</sub>
    </td>
  </tr>
</table>

### Products

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/products.png" alt="The Products page" width="100%">
      <br><sub><b>Product catalogue.</b> Every product from both retailers, searchable by title, item, model or brand, with its latest price and stock.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/product-detail.png" alt="A product opened beside the list" width="100%">
      <br><sub><b>Product detail.</b> Each normalized attribute (size, chemistry, pack count…), with where it was read from and any source that disagreed.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top" align="center">
      <img src="docs/images/product-history.png" alt="A product's price history and matches" width="70%">
    </td>
    <td width="50%" valign="top">
      <sub><b>Price history and matches.</b> Further down the same panel: every price reading with its source, and each Home Depot product it was paired with, by what kind of match and whether a rule or a person accepted it.</sub>
    </td>
  </tr>
</table>

### Matches

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/matches.png" alt="A pair waiting for review" width="100%">
      <br><sub><b>Review queue.</b> A pair the rules could not settle, side by side, with the attributes that differ marked and the reason it needs a person.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/matches-settled.png" alt="A pair accepted by rule" width="100%">
      <br><sub><b>Settled without a person.</b> A same-item pair accepted by rule (brand and model number agree), shown so a person can check how often the rules are right.</sub>
    </td>
  </tr>
</table>

### Compare

<img src="docs/images/compare-by-size.png" alt="Price per cell by size, as a matrix and as bars" width="100%">
<sub><b>Price per cell, by size.</b> Fleet Farm against The Home Depot for each battery size, priced for our pack sizes: cheaper across every size, by the most on coin cells and specialty sizes.</sub>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/compare-items.png" alt="Item-level price comparison, dearest first" width="100%">
      <br><sub><b>Item by item.</b> Each of our products beside its match, the competitor's price scaled to our pack, the gap, and whether it counts. Comparable products of another brand are shown but never counted.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/compare-cheaper.png" alt="Products where we are cheaper" width="100%">
      <br><sub><b>Where we are cheaper.</b> The same table filtered by standing. Tabs split the list into compared, cheaper, at parity, dearer, shown only and not compared.</sub>
    </td>
  </tr>
</table>

### Recommendations

<img src="docs/images/recommendations.png" alt="Recommendations under the Match and Beat by 5% strategies" width="100%">
<sub><b>Strategies side by side.</b> Cuts, rises and holds under <i>Match</i> and <i>Beat by 5%</i>, the simulated weekly margin if every change is made, and why prices hold.</sub>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/recommendations-changes.png" alt="Recommended price changes, largest weekly effect first" width="100%">
      <br><sub><b>Every change, explained.</b> Current and recommended price, the competitor's price for our pack, margin before and after, and each constraint that shaped the number (the 15% cap on a move, price endings).</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/recommendations-cuts.png" alt="Recommended price cuts" width="100%">
      <br><sub><b>Cuts only.</b> The nine products where Fleet Farm is dearer on the same item. Every row can be downloaded as a CSV file.</sub>
    </td>
  </tr>
</table>

## Quick start

Requires Node 24 or newer.

### Try it without any API key

Saved responses in `tests/fixtures/replay/` stand in for both retailers, so a run makes no network request and needs no key. Create `.env.local` with:

```bash
DATABASE_PATH=data/demo.db
ACQUIRE_REPLAY_DIR=tests/fixtures/replay
# The saved Home Depot answers come from store 6891, so pin it.
HOMEDEPOT_STORE_ID=6891
HOMEDEPOT_STORE_ZIP=10451
# Slow each saved answer down a little, so the run can be watched step by step.
ACQUIRE_REPLAY_DELAY_MS=1500
```

Then:

```bash
npm install
npm run setup     # creates the database, applies migrations, loads reference data
npm run dev       # the dashboard and the worker: http://127.0.0.1:3000
```

Press **Start run** on the Pipeline page. The sample is small (a few battery pages from each retailer), but it goes through every step, from collecting to recommending.

### Run it on live prices

A live run needs your own [SerpApi key](https://serpapi.com/manage-api-key) for Home Depot prices. The free plan gives 250 calls a month; one battery run uses about 44. Fleet Farm's pages need no key. The repository holds no key.

```bash
cp .env.example .env.local   # then set SERPAPI_KEY
npm run setup
npm run dev
```

`.env.local` is ignored by git. Never commit a real key. Every other setting has a default; `.env.example` lists them.

## Tech stack

| Layer | Tools |
|---|---|
| Dashboard | Next.js 16 (App Router), React 19, Tailwind CSS 4, shadcn/ui |
| Data | SQLite (better-sqlite3), Drizzle ORM and migrations |
| Pipeline | A TypeScript worker with a lease-based job queue, run by `tsx` |
| Validation | Zod for settings, API answers and page data |
| Tests | Vitest (3,800+ unit and integration tests, about 98% statement coverage), Playwright for the dashboard end to end |

## Project structure

```text
src/
├── acquire/    where raw responses come from: SerpApi, Fleet Farm pages, replay, archive
├── extract/    pure parsers: page or API text in, typed products and prices out
├── core/       pure logic: normalizing, matching, comparing, pricing, category profiles
├── pipeline/   the worker and its stages
├── llm/        the adjudicator (budget, stored answers, checks)
├── db/         schema, queries, job queue and run state
├── config/     settings schema, defaults, reference data
└── app/        the Next.js dashboard (queues work by writing rows; never runs it)
scripts/        command-line entry points (setup, worker, one-shot runs, re-runs)
tests/          fixtures, integration and end-to-end tests
docs/           guide, status log, screenshots
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the dashboard and the worker together |
| `npm run pipeline:run -- batteries` | Runs one category from start to end and exits |
| `npm run pipeline:recompare -- <run>` | Works out a run's comparisons and recommendations again, with no new request |
| `npm run check` | Lint, type check, and tests with coverage |
| `npm run test:e2e` | Browser tests against a throwaway database and saved responses |

All commands, and what each step does in detail, are in the [Guide](docs/GUIDE.md#commands).

## Documentation

- [Guide](docs/GUIDE.md): how each step behaves, the matching and pricing rules, commands and code layout
- [Status log](docs/STATUS.md): dated notes on each build step and each real run
- [Requirements](REQUIREMENTS.md): what the tool must do, and the decisions behind it
- [Feasibility spike](docs/spike/P0.0-findings.md): what was tested before building

## Limitations

- **Costs and sales volumes are simulated.** Margins and weekly figures show how the rules behave, not real economics.
- **The Claude adjudicator is not connected yet.** Pairs the rules cannot settle wait for a person.
- **Trash bags, light bulbs and power tools** are set up but have not had a real run yet.
- **Single user, local only.** The dashboard has no sign-in and listens on `127.0.0.1`.

## License

[MIT](LICENSE)
