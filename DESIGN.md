> **SUPERSEDED.** This file is the first draft from 2026-11-23 and is out of date. The current design is the online doc linked at the top of `REQUIREMENTS.md`.

# Pricing Intelligence Agent — Engineering Design & Implementation Plan

> **Status:** Draft for review · **Date:** 2026-11-23 · **Owner:** Joyce
> **Scope:** Phase 0 (Batteries, Lowe's vs Home Depot), structured so Phases 1–4 extend it without rework.
> **Companion to:** `REQUIREMENTS.md`. Where the two disagree, §1 records the disagreement and §1.5 states the assumption this design builds on. `REQUIREMENTS.md` has not been edited.
> **This document contains no code by intent.** Schemas, algorithms and interfaces are specified in prose and tables.

---

## 0. Summary

**Review verdict: the requirements are not ready to build as written.** The handoff note says all decisions are finalized; only the 11 in §11 are. Three findings change the plan:

1. **Scraping feasibility is unproven for the anchor catalog.** Lowe's returns an Akamai "Access Denied" (HTTP 403) to a plain HTTP client even for `robots.txt` (checked from this machine, 2026-11-23). The requirements list anti-bot risk for competitors only, schedule the scrapers third, and name paid proxies as the mitigation despite a $0 budget. This design moves a feasibility spike to the front and makes every downstream stage runnable without live scraping.
2. **The matching tiers conflate match *type* with match *confidence*, and Tier 2 is defined two different ways.** Fuzzy model-number matching, as specified, will produce wrong exact matches for batteries (Duracell `MN1500B24` is AA, `MN2400B24` is AAA: edit distance 2).
3. **Several definitions Phase 0f depends on are still open:** margin vs markup, which match types may drive a recommendation, the confidence threshold, the price-index formula, the store to pin, and what "Batteries" includes.

Each gap is resolved here with a stated default so the design is complete. **Six defaults need your confirmation** (§1.5, marked ★) because they change a stated requirement or spend money.

**Architecture in one paragraph:** a local, single-user modular monolith in TypeScript. Two processes share one SQLite file: the Next.js app (dashboard, reads, and enqueueing commands) and a worker (all long-running pipeline stages). Acquisition, extraction, normalization, matching, comparison and recommendation are separate stages with persisted outputs, so each can be re-run alone. Raw page snapshots are stored on disk, so parsers can be fixed and re-run without re-requesting pages. Domain logic (normalization, matching, pricing) is pure and I/O-free.

### What was verified vs assumed

| Item | Result | How |
|---|---|---|
| `homedepot.com/robots.txt` | Fetched (200). Under `User-agent: *`: `/b/` category and `/p/` product paths are not disallowed (except `/b/Featured-Products*`, `/p/qv/`). **Disallowed:** `/s/` (search), `/*Ntt-*`, `/*Ntk-*`, `/*Search?*`, `/*AjaxNavigation*`, `/compare?*`. No `Crawl-delay`. Sitemap: `/sitemap/main.xml`. | Fetched 2026-11-23 |
| `lowes.com/robots.txt` | **403 Access Denied** (Akamai edge error page) from both a fetch service and `curl` on this machine. Rules unknown. | Fetched 2026-11-23 |
| Retailer Terms of Use | **Not reviewed.** robots.txt permission is not ToS permission. | — |
| Package versions | next 16.4.6, react 19.3.1, drizzle-orm 0.45.4, drizzle-kit 0.31.11, better-sqlite3 13.2.0 (needs Node ≥ 22), playwright 1.65.1, @anthropic-ai/sdk 1.13.0, zod 4.6.7, tailwindcss 4.3.5, vitest 5.1.1, fast-check 4.11.0, tsx 4.23.15 | npm registry, 2026-11-23 |
| Local runtime | Node 24.12.0, npm 11.6.2. Directory is **not** a git repo. | Local |
| Page internals (embedded JSON, UPC presence, PLP price fields, marketplace sellers) | **Assumed, not verified.** Every such statement below is tagged *(confirm in spike)*. | — |

---

## 1. Requirements Review — Findings

### 1.1 Blockers

| # | Finding | Where | Consequence | Resolution in this design |
|---|---|---|---|---|
| B1 | Lowe's blocks non-browser clients outright; Lowe's is absent from the anti-bot table. | REQ §4.2 | The source catalog may not be scrapable by headless automation. Everything downstream depends on it. | Spike first (§15, P0.0). Three acquisition modes behind one interface (§5.2). Fixtures let all later phases proceed regardless. |
| B2 | Mitigation for the top risk is "proxy rotation, scraping APIs". | REQ §12 vs §1, §11 #1 | Contradicts $0 budget and single-IP policy. There is no stated plan for being blocked. | Block handling is stop-and-fall-back, never escalate (§5.5). |
| B3 | "Respect robots.txt / polite scraping" alongside "Playwright stealth" and "rotate user agents". | REQ §4, §9 | Stealth patches and UA rotation are detection evasion. They contradict the polite posture and decision #10 ("proceed cautiously"), and they are fragile against Akamai. | ★ Default: honest browser, no stealth plugin, no UA rotation, no proxies (§5.1). |
| B4 | "Single zip (national default)". | REQ §11 #8 | No national default exists. Both retailers price and stock per store; without a pinned store the price may be absent or silently follow IP geolocation, mixing regions across runs. Schema has `zip_code` but no store. | ★ Pin one store per retailer in the same metro; verify store on every page; record `store_id` on every observation (§5.4). |
| B5 | $0 budget vs Claude API. | REQ §1 vs §11 #7 | The API is paid. No cap, no cost estimate. | ★ LLM is optional, cached, and capped per run (§8). Pipeline completes with no API key. |

### 1.2 Contradictions and definition errors

| # | Finding | Where | Resolution |
|---|---|---|---|
| C1 | Tier 2 is "same brand, different pack" in §5.1 but "same brand, fuzzy model match + attribute similarity" in §10 0e. | REQ §5.1 vs §10 | §7.1: `equivalent` = same brand + product line + size + chemistry, any pack count. No fuzzy model matching in any accepting rule. |
| C2 | Confidence ranges are bound to tiers (Tier 3 = 50–74%). A cross-brand comparable can be identified with near-certainty; the tier says what the relationship *is*, confidence says how sure we are. | REQ §5.1 | Two fields: `match_type` and `confidence` (§7.1). |
| C3 | Tier 4 (category benchmark) and Tier 5 (no match) are not product pairs, yet `matches` is a pair table. | REQ §5.1, §8.2 | Tier 4 is an aggregate computed in the compare stage; Tier 5 is the absence of a row (§9.3). |
| C4 | Margin floor is "cost + X%" (markup) in §6.3 and "15% margin" in §6.1. At $10 cost these give $11.50 vs $11.77. | REQ §6 | ★ Gross margin on price: `(price − cost) / price` (§10.2). |
| C5 | Order of operations between beat-by-%, psychological rounding, max-change and margin floor is undefined. Rounding down after flooring breaks the floor. | REQ §6.1, §6.3 | Fixed precedence and a feasible-interval algorithm (§10.3). |
| C6 | Pipeline has 8 steps in §8.3, the dashboard stepper has 5. Step 8 "push to pricing system" contradicts "recommendations only". Review is placed after Recommend, but match review must precede comparison. | REQ §8.3 vs §10 0b | Five visible stages; review is a non-blocking gate inside Match; no execute step (§12.1). |
| C7 | `JSONB` column type. | REQ §8.2 | SQLite stores JSON as text; validated at the boundary (§4.1). |
| C8 | "Drizzle ORM (or Prisma)". | REQ §10 0a | Drizzle, per the handoff note. |
| C9 | "Next.js 14+". Current stable is 16.x. | REQ §8.1 | Use current stable; version-sensitive points flagged in §3.4. |
| C10 | Status header reads "Discovery / Brainstorming"; footer reads "Ready to build". ~35 key questions remain unchecked, some answered inline, some not. | REQ header, §2–§9 | §1.5 lists the ones this design had to answer. |
| C11 | "Cache aggressively" vs weekly freshness; "don't recommend on old data" has no threshold. | REQ §9, §12 | Freshness windows defined (§9.1). Snapshots are an archive, not a cache that substitutes for a scrape. |
| C12 | Risk mitigation mentions "alerts on failures"; Notifications are "None for MVP". | REQ §12 vs §8.1 | Failures surface in the dashboard only. |

### 1.3 Gaps

| # | Gap | Resolution |
|---|---|---|
| G1 | No normalization stage. Raw scraped specs go straight to matching. | Explicit stage with versioned output (§6). |
| G2 | UPC is the top matching signal, but neither retailer is known to show UPC on the page *(confirm in spike)*. Manufacturers also ship retailer-exclusive pack sizes and model numbers, so exact brand+model overlap will be lower than "easy to match" implies. | Matching must work with zero UPCs. The pack-normalized `equivalent` rule is expected to carry most of the coverage (§7). |
| G3 | "Batteries" is unscoped. The retail category includes power-tool packs, automotive, chargers, device batteries, mixed-size assortments. The attribute list covers only AA/AAA/C/D/9V. | ★ In-scope definition (§6.3). |
| G4 | Retailer taxonomies differ; schema has no mapping from our category to each retailer's listing URLs. | `retailer_categories` table (§4.2). |
| G5 | Schema omissions: availability, image, rating (all listed in REQ §4.1), store id, seller (1P/3P), job lineage on prices, uniqueness constraints, review state beyond a boolean, match evidence, rejected-match memory, cost table, strategy config, run grouping, per-URL task state. Money type unspecified. | Full model in §4. |
| G6 | Match cardinality undefined. One Lowe's SKU can match several HD SKUs (pack variants). Which one prices it? | Primary-match selection rule (§9.2). |
| G7 | KPIs undefined: price index (ratio of averages or average of ratios? weighted?), coverage (which tiers?), win rate (ties?), opportunity size (needs a demand model that does not exist). | Definitions in §9.4. |
| G8 | Which match types may drive a recommendation, and at what confidence, is an unchecked question that 0f cannot proceed without. | ★ Default: `exact` and `equivalent` only, confidence ≥ 0.85, pack ratio within 0.5–2× (§10.1). |
| G9 | No matching ground truth ("training set?" is unchecked). Without it, accuracy claims and LLM value are unmeasurable. | Golden set produced through the review UI (§7.6). |
| G10 | Long-running Playwright work inside Next.js routes/server actions. | Separate worker process (§3.2). |
| G11 | Weekly cron on a laptop: runs are skipped when the machine sleeps; intervals will be irregular. | Manual trigger in Phase 0; all time-series logic uses actual `observed_at`, never assumes 7-day spacing (§12.5). |
| G12 | MAP "flag violations": no MAP data source exists. | Out of scope until a source is identified. |
| G13 | Testing strategy absent. Live sites cannot be test dependencies. | Fixture-driven strategy (§14.5). |
| G14 | Simulated cost generation is unspecified. If cost is derived from *current* price each run, margin never changes and the floor never binds. | Seeded, generated once per SKU from first-observed price (§11). |
| G15 | Success target (8 categories, 11 retailers, 6 months, $0) is not supported by evidence. Amazon and Walmart are harder than the two Phase 0 targets. | Phase gate: do not plan Phase 1 scrapers until the Phase 0 spike result is known. |

### 1.4 Handoff-note issues

- `create-next-app` refuses to scaffold into a directory containing files it does not recognise; `REQUIREMENTS.md`, `DESIGN.md` and `.claude/` will trigger this. Scaffold into a temporary sibling directory and move the output in, or scaffold into a subdirectory deliberately. Decide before running it (§15, P0.1).
- The directory is not a git repository. Initialise it first so scaffolding lands as a reviewable first commit.
- The step list has no feasibility check before building the dashboard shell.

### 1.5 Decisions assumed by this design

★ = changes a stated requirement or spends money; please confirm. The rest are defaults chosen to unblock design and are cheap to change.

| ID | Question | Assumed | Changing it affects |
|---|---|---|---|
| ★D1 | Stealth / UA rotation? | No. Real Chrome, headed, honest UA, one profile, no proxies. If blocked: stop, then assisted capture or file import. | §5 only |
| ★D2 | LLM spend | Optional. Hard cap per pipeline run, default **$5**. Model configurable; default `claude-opus-5-5` at low effort (~$3 for a first full run, estimate). `claude-haiku-5-5` is ~40× cheaper (~$0.10); the golden set (§7.6) decides whether it is accurate enough. | §8 |
| ★D3 | Store pinning | One Lowe's store and one Home Depot store in the same metro, chosen by you once in the browser. Zip recorded. | §5.4 |
| ★D4 | Batteries scope | Single-size consumer cells: AA, AAA, C, D, 9V, coin/button, specialty (CR123A, 23A, N, AAAA), including rechargeable NiMH. Everything else stored but `in_scope = false`. | §6.3 |
| ★D5 | What drives a recommendation | `exact` + `equivalent` matches, confidence ≥ 0.85, accepted status, pack ratio 0.5–2×. `comparable` (cross-brand) is display-only. | §10.1 |
| ★D6 | Margin definition | Gross margin on price. Floor 15%. | §10.2 |
| D7 | Marketplace (3P) offers | Record seller where visible; exclude non-1P from comparison. | §4.2, §9 |
| D8 | In-store-only pricing | Online price for the pinned store only. | §5 |
| D9 | Category taxonomy | Our own canonical tree; subcategory assigned from normalized attributes, not retailer breadcrumbs. | §4.2, §6 |
| D10 | Request pacing | One page at a time per retailer, 5–10 s jittered gap (stricter than REQ's 1–3 s). | §5.5 |
| D11 | Competitor out of stock | Hold; no recommendation. | §10.1 |
| D12 | Competitor on promotion | Compare against effective (promo) price; flag it. | §10.1 |
| D13 | Price increases | Allowed, flagged as `increase`. | §10.3 |
| D14 | Scheduling | Manual trigger in Phase 0. | §12.5 |
| D15 | Auth on dashboard | None; server bound to loopback. | §14.4 |

---

## 2. Phase 0 Scope

**In:** one category (Batteries), two retailers (Lowe's as self, Home Depot as competitor), one pinned store each, manual pipeline trigger, dashboard with pipeline stepper, products, match review, comparison, recommendations.

**Out (explicit non-goals):** other retailers and categories; scheduling; strategy editing UI (config is displayed, edited in a seed file); what-if simulator; product roles; MAP; shipping/loyalty/member pricing; image similarity; embeddings; exports beyond a single recommendations CSV; authentication; deployment; notifications.

**Phase 0 exit criteria**

1. One full pipeline run completes from the dashboard with every stage's state visible.
2. ≥ 95% of discovered in-scope products per retailer have a parsed price and normalized `size`, `chemistry`, `pack_count`.
3. Matching precision on the golden set: `exact` ≥ 0.98, `equivalent` ≥ 0.95. Recall is reported, not gated.
4. Every recommendation is traceable to the two price observations, the match, the cost row and the strategy config that produced it.
5. No recommendation violates the margin floor (enforced by property tests).
6. A second weekly run adds observations without duplicating products or resurrecting rejected matches.

---

## 3. Architecture

### 3.1 Principles

1. **Stages are separable and re-runnable.** Each writes durable output the next stage reads. Re-running a stage never requires re-running an earlier one.
2. **Acquire once, parse many times.** Raw responses are archived before parsing. A parser bug is fixed by re-parsing, not re-requesting.
3. **Pure core.** Normalization, matching, comparison and pricing are deterministic functions of their inputs with no I/O, clock or randomness (seeded where needed).
4. **Append-only facts, versioned derivations.** Price observations are never updated. Derived rows (attributes, matches, recommendations) carry the version of the logic that produced them.
5. **Human decisions are sticky.** Nothing automated overwrites an approve/reject.
6. **Fail closed on data quality.** Missing price, unknown pack count, wrong store, stale observation: the SKU is excluded with a reason code, never guessed.
7. **Immutability in code.** No in-place mutation of domain objects; updates produce new values (per project coding rules).

### 3.2 Process model

| Process | Responsibilities | Must not |
|---|---|---|
| **Web** (Next.js) | Render dashboard from DB; validate and enqueue commands (start run, cancel, approve/reject match); serve job-status polling and CSV export. | Import Playwright; run any stage inline; hold a request open for a job. |
| **Worker** (Node, long-lived) | Claim jobs, run stages, write progress and heartbeats, own the browser. Also exposes each stage as a one-shot CLI command for debugging and later scheduling. | Serve HTTP. |

They communicate only through SQLite (WAL mode). The `jobs` table is the queue.

**Why not run jobs inside Next.js:** a scrape lasts tens of minutes; dev-server hot reload re-evaluates modules and orphans in-flight work; module-level state is duplicated across route bundles; a browser tab closing must not cancel a crawl. A separate worker removes all four.

**Why not a queue library or Redis:** one user, one machine, jobs per week counted in tens. A table with atomic claim is sufficient and inspectable.

### 3.3 Module layout (by domain, not by type)

| Path | Contents | Depends on |
|---|---|---|
| `src/core/money`, `src/core/gtin`, `src/core/text` | Integer-cent arithmetic and rounding, GTIN normalization + check digit, text canonicalization | nothing |
| `src/core/normalize/` | Category profiles (batteries first), attribute extractors, brand/product-line dictionaries | core utils |
| `src/core/matching/` | Blocking, rules, scoring, primary-match selection | normalize types |
| `src/core/compare/` | Unit-price comparison, KPI formulas | money |
| `src/core/pricing/` | Strategies, constraints, feasible-interval solver | money |
| `src/core/simulate/` | Seeded cost/volume generator | money |
| `src/db/` | Drizzle schema, migrations, connection factory, one repository per aggregate | drizzle |
| `src/acquire/` | Page-source interface and its three implementations, politeness controller, robots evaluator, block detector, snapshot store | playwright (browser impl only) |
| `src/extract/<retailer>/` | Pure parsers: snapshot → typed raw records | zod |
| `src/llm/` | Adjudicator client, prompt + schema versions, cache, budget guard | anthropic sdk |
| `src/pipeline/` | Stage runners, job runner, state machine, CLI entry | all of the above |
| `src/app/` | Routes, server actions, UI components | db repositories, core types |
| `src/config/` | Env schema, defaults, seed data | zod |
| `tests/fixtures/`, `tests/golden/` | Sanitized snapshots, labelled match pairs | — |
| `data/` (gitignored) | SQLite file, raw snapshots, browser profile, generated CSVs, logs | — |

Rules: `src/core` imports nothing outside itself. `src/app` never imports `src/acquire`, `src/llm` or `src/pipeline` (enforced by a lint boundary rule). Files stay under ~400 lines; functions under 50.

### 3.4 Stack and version-sensitive points

Use the versions in §0, pinned exactly in the lockfile.

| Point | Risk | Handling |
|---|---|---|
| `better-sqlite3` is a native addon | Bundler tries to bundle it; build or runtime failure | Declare it as a server-external package in Next config (option name differs across Next majors; confirm against 16.x docs). Never import `src/db` from a client component. |
| Next.js caching defaults | Pages render stale DB data | All data pages opt into dynamic rendering explicitly; confirm the mechanism for 16.x rather than relying on 14-era knowledge. |
| Dev hot reload | Multiple DB connections, leaked file handles | Connection held in a process-global singleton in the web process. |
| Tailwind 4 / shadcn | Config model differs from Tailwind 3 tutorials | Let the shadcn initializer generate config; do not hand-port v3 snippets. |
| zod 4 | API differences from zod 3 examples | Follow v4 docs. |
| Worker environment | Next loads `.env.local` automatically; a plain Node worker does not | One shared env module, loaded explicitly by the worker entry, validated at startup in both processes. |
| Playwright browser | Bundled headless Chromium differs from installed Chrome | Worker drives the installed Chrome channel, headed (§5.1). Playwright's own test runner is used only for dashboard E2E. |

---

## 4. Data Model

### 4.1 Conventions

- **Money:** integer cents. No floating-point money anywhere, including JSON columns.
- **Ratios and percentages:** integer basis points when stored. Confidence is a real in [0, 1].
- **Time:** integer epoch milliseconds, UTC. `observed_at` is the moment the page was fetched, not the job start.
- **Identifiers from retailers and all barcodes:** text, never numeric (leading zeros).
- **JSON columns:** text, each with a `schema_version` inside the payload, parsed through a zod schema on every read.
- **Enums:** text with CHECK constraints.
- **Connection pragmas, every connection:** foreign keys on, WAL journal, busy timeout 5 s, synchronous normal.
- **Migrations:** generated SQL files committed to the repo and applied by an explicit command. No schema push. Both processes check the applied migration version at startup and refuse to run on mismatch.
- **Transactions:** the SQLite driver is synchronous. A transaction body must not await anything; an async body commits before the awaited work runs. Keep write transactions short (one page's worth of rows).
- **Upsert merge policy for products:** never overwrite a non-null value with null; a detail-page value outranks a listing-page value; `first_seen_at` is never updated.

### 4.2 Tables

**`retailers`** — `id`, `slug` (unique: `lowes`, `homedepot`), `name`, `base_url`, `role` (`self` | `competitor`), `allowed_hosts` (JSON list), `store_id`, `store_zip`, `pacing` (JSON: min/max delay, max pages), `is_active`, timestamps.

**`categories`** — canonical taxonomy. `id`, `slug` (unique), `name`, `parent_id` (self-reference, nullable), `matching_profile` (e.g. `batteries`), `priority`, `is_active`, timestamps. Cycle prevention is enforced in the repository, since SQLite cannot express it.

**`retailer_categories`** — where a canonical category lives on a retailer's site. `id`, `retailer_id`, `category_id`, `entry_url`, `label`, `is_active`. Unique (`retailer_id`, `entry_url`). Several rows per category are normal.

**`products`** — one row per retailer listing.
`id`, `retailer_id`, `external_id` (retailer's stable item id), `category_id` (nullable until normalized), `url` (canonical, tracking params stripped), `title`, `brand_raw`, `model_raw`, `upc` (GTIN-14 text, nullable), `image_url`, `seller_type` (`first_party` | `third_party` | `unknown`), `raw_attributes` (JSON, as scraped), `attributes` (JSON, normalized; see §6), `attributes_version`, `brand_norm`, `model_norm`, `pack_count` (nullable int), `in_scope` (bool), `scope_reason`, `rating`, `review_count`, `status` (`active` | `delisted`), `first_seen_at`, `last_seen_at`, `details_fetched_at`, timestamps.
Unique (`retailer_id`, `external_id`). Indexes: (`retailer_id`, `category_id`, `in_scope`), (`brand_norm`, `model_norm`), (`upc`).
`brand_norm`, `model_norm`, `pack_count` duplicate values inside `attributes` on purpose: they are join and filter keys.

**`price_observations`** — append-only. Replaces REQ's `prices`.
`id`, `product_id`, `job_id`, `pipeline_run_id`, `observed_at`, `price_cents` (what a shopper pays now; nullable), `regular_price_cents` (list/"was" price; nullable), `is_promo`, `promo_text`, `price_status` (`ok` | `hidden` | `range` | `unavailable` | `parse_failed`), `availability` (`in_stock` | `out_of_stock` | `limited` | `unknown`), `store_id`, `zip_code`, `source` (`listing` | `detail` | `import`), `snapshot_id`.
Unique (`product_id`, `pipeline_run_id`, `source`). Index (`product_id`, `observed_at` desc).
CHECK: `price_cents > 0` when `price_status = 'ok'`, null otherwise. A zero or negative price can never be stored.
REQ's `price` / `sale_price` pair is ambiguous about which one is current; this pair is not.

**`pipeline_runs`** — one end-to-end run for a category. `id`, `category_id`, `trigger` (`manual` | `scheduled`), `status`, `config_snapshot` (JSON: thresholds, strategy id, algorithm versions), `kpis` (JSON, written by the compare stage), `started_at`, `finished_at`.

**`jobs`** — one stage execution; generalizes REQ's `scrape_jobs`.
`id`, `pipeline_run_id`, `stage` (`acquire` | `extract` | `normalize` | `match` | `compare` | `recommend` | `simulate_costs`), `retailer_id` (nullable), `params` (JSON), `status` (`queued` | `running` | `succeeded` | `partial` | `failed` | `blocked` | `cancelled`), `progress_done`, `progress_total`, `stats` (JSON), `error_code`, `error_detail`, `attempt`, `cancel_requested`, `locked_by`, `heartbeat_at`, `queued_at`, `started_at`, `finished_at`.

**`fetch_tasks`** — one URL within an acquire job; makes crawls resumable and failures inspectable.
`id`, `job_id`, `url`, `kind` (`listing` | `detail` | `robots`), `product_id` (nullable), `status` (`pending` | `done` | `failed` | `blocked` | `skipped`), `attempts`, `http_status`, `outcome_code`, `snapshot_id`, `fetched_at`. Unique (`job_id`, `url`).

**`snapshots`** — index of archived raw responses. `id`, `retailer_id`, `kind`, `url`, `path` (relative to `data/raw`), `content_hash`, `byte_size`, `store_id_seen`, `captured_at`, `capture_mode` (`browser` | `assisted` | `import`). Unique (`content_hash`, `url`).

**`matches`**
`id`, `source_product_id` (self retailer), `target_product_id` (competitor), `match_type` (`exact` | `equivalent` | `comparable`), `confidence`, `method` (`upc` | `brand_model` | `attributes` | `llm`), `pack_ratio_bps`, `evidence` (JSON: per-attribute comparison, rule fired, scores), `llm_call_id` (nullable), `algorithm_version`, `status` (`auto_accepted` | `needs_review` | `approved` | `rejected` | `superseded`), `needs_recheck` (bool), `reviewed_at`, `review_note`, timestamps.
Unique (`source_product_id`, `target_product_id`). CHECK source ≠ target. Rejected rows are kept permanently: they are the memory that stops a re-run proposing the pair again.

**`llm_calls`** — cache, cost ledger and audit record.
`id`, `purpose`, `model`, `prompt_version`, `input_hash`, `request` (JSON), `response` (JSON), `stop_reason`, `input_tokens`, `output_tokens`, `cost_microusd`, `latency_ms`, `status`, `pipeline_run_id`, `created_at`. Unique (`model`, `prompt_version`, `input_hash`).

**`product_costs`** — simulated. `product_id` (PK), `unit_cost_cents`, `weekly_units`, `source` (`simulated`), `seed`, `basis_price_cents`, `generated_at`.

**`strategy_configs`** — immutable versions. `id`, `category_id` (nullable = default), `name`, `strategy_type` (`match` | `beat_pct` | `beat_abs`), `params` (JSON: beat amount, floor margin bps, max change bps, allowed endings, eligible match types, min confidence, pack-ratio bounds, dead-band, allow_increase), `is_active`, `created_at`. Editing creates a new row; old rows stay so past recommendations remain explainable.

**`comparisons`** — one row per self product per competitor per run.
`id`, `pipeline_run_id`, `source_product_id`, `competitor_retailer_id`, `match_id` (nullable), `self_observation_id`, `competitor_observation_id`, `self_price_cents`, `competitor_price_cents`, `competitor_equiv_price_cents` (scaled to our pack), `gap_cents`, `gap_bps`, `position` (`cheaper` | `parity` | `pricier` | `not_comparable`), `exclusion_reason` (nullable). Unique (`pipeline_run_id`, `source_product_id`, `competitor_retailer_id`).

**`price_recommendations`**
`id`, `pipeline_run_id`, `comparison_id`, `product_id`, `strategy_config_id`, `current_price_cents`, `target_price_cents` (before constraints), `recommended_price_cents`, `action` (`decrease` | `increase` | `hold`), `reason_code`, `constraints_applied` (JSON, ordered), `unit_cost_cents`, `margin_before_bps`, `margin_after_bps`, `est_weekly_margin_delta_cents`, `status` (`proposed` | `accepted` | `dismissed`), `created_at`.

**Deferred:** a general `audit_log` (REQ §7.1 Audit Trail, Phase 3). Phase 0 auditability comes from immutable strategy versions, sticky match rows and per-run recommendation rows.

---

## 5. Acquisition

### 5.1 Posture (D1)

- Installed Chrome, headed, with a dedicated persistent profile under `data/browser-profile/`. No stealth plugin, no fingerprint patching, no user-agent override or rotation, no proxy, no CAPTCHA solving.
- Only public pages a logged-out shopper can open. No login.
- Never request a path the retailer's robots.txt disallows. For Home Depot this rules out search (`/s/`) and `Ntt-`/`Ntk-` facet URLs: **discovery uses category browse pages only.**
- Passive capture: read what the page itself loads (embedded JSON, the page's own data responses). Do not replay or construct calls to internal APIs.
- You should read both retailers' Terms of Use before the first automated run; this design does not assess them.

### 5.2 Three acquisition modes, one interface

A page source takes a URL and returns a snapshot (final URL, status, HTML, captured data responses, store seen). Everything after that is identical for all modes.

| Mode | How pages are obtained | When |
|---|---|---|
| **browser** | Worker navigates the dedicated Chrome window itself, paced per §5.5. | Default, if the spike shows pages load. |
| **assisted** | You browse the category pages in the dedicated window; the worker only listens and archives what loads. No automated navigation. | Automated navigation is blocked but normal browsing works. Realistic for listing pages (tens per retailer); detail pages are then fetched only for products the listing data cannot normalize. |
| **import** | Worker ingests saved page files or HAR exports dropped into `data/import/<retailer>/`. | Both of the above fail, and for tests. |

The mode is a per-retailer setting. Lowe's and Home Depot may end up on different modes.

### 5.3 Crawl plan

**Discover** (listing pages): start from each `retailer_categories.entry_url`; paginate until the count of unique products collected reaches the total the page reports, or a hard page cap is hit. Termination is by reported total, not by absence of a "next" control. Sponsored cards and cross-category carousels are dropped by container, then again by the scope filter.

**Detail** (product pages), only when needed: product is new; `details_fetched_at` is older than 8 weeks; listing title changed; or normalization lacks a required attribute.

**Weekly refresh:** listing pages only, if the spike confirms listing data carries price, availability and item id *(confirm in spike)*. This cuts a weekly run from several hundred requests per retailer to a few tens. Each run also re-fetches detail pages for a 5% sample and logs any listing-vs-detail price disagreement; a disagreement rate above 2% disables listing-only refresh for that retailer.

**Budget estimate** (assuming ~300–500 products per retailer, 24 per listing page, 7.5 s mean gap): first run ≈ 25 listing + up to 500 detail requests ≈ 65 minutes per retailer. Weekly refresh ≈ 25 listing + ~40 detail ≈ 8 minutes.

### 5.4 Store pinning (D3)

1. One-time setup: the worker opens the dedicated window; you pick the store on each site. The profile keeps it.
2. Every snapshot records the store id the page reports.
3. The extractor rejects any snapshot whose store differs from `retailers.store_id` (`wrong_store`). No observation is written.
4. Three consecutive `wrong_store` outcomes abort the job with a clear "re-select store" message. This catches cookie expiry mid-run.

### 5.5 Politeness and block handling

- Concurrency 1 per retailer. The two retailers may run in parallel (different hosts).
- Gap between navigations: uniform random 5–10 s (D10). A per-run request cap per retailer.
- robots.txt is fetched through the browser at job start, cached 24 h, evaluated with a parser that supports `*` and `$` patterns. Any planned URL that is disallowed is marked `skipped` with reason. If robots.txt cannot be read at all, the job does not start in `browser` mode.
- Host allowlist: the worker navigates only to hosts in `retailers.allowed_hosts`. Links leading elsewhere (ads, redirects) are never followed.
- **Block detection** classifies every response: HTTP 403/429; edge "Access Denied" body; challenge or CAPTCHA interstitial; redirect to an unexpected host or to a generic page; listing page with zero product cards.
- **On a block:** stop issuing requests to that retailer; wait 5 minutes; retry that one URL once. A second block ends the job as `blocked` and starts a 24-hour cooldown for the retailer, enforced when jobs are claimed. No automatic escalation of any kind.
- Transient errors (timeouts, 5xx): up to 2 retries with exponential backoff, then the task is `failed` and the crawl continues.

### 5.6 Extraction

Parsers are pure: snapshot in, typed raw records or a typed failure out. No network, no DB.

Source priority within a page: (1) structured data embedded in the page (schema.org JSON-LD, hydration state) and the page's own captured data responses; (2) DOM selectors as fallback. *(Which exist on each site: confirm in spike.)* When two sources disagree on price, the observation is written as `parse_failed` with both values in the job stats.

**Drift canary:** after extraction, if fewer than 90% of fetched pages yield the required fields (item id, title, price status), the job fails with `parser_drift` and nothing downstream runs. This is the detection mechanism for site redesigns and A/B variants.

### 5.7 Failure modes to design against

| Failure | Prevention |
|---|---|
| Lazy-loaded grid parsed before all cards render | Wait on the page's reported count; compare parsed count per page to expected page size. |
| Pagination loop (last page links back to first) | Stop on reported total, on a page yielding no new ids, or on the page cap. |
| Same product appears on several pages or in sponsored slots | Dedupe by `external_id` within the job. |
| Discontinued product redirects to a category or search page | Compare final URL and page type to the request; mark product `delisted`, write no observation. |
| Price shown as a range, "see price in cart", or absent when out of stock | `price_status` records it; `price_cents` stays null. |
| Per-unit display price ("$0.50 / battery") parsed as the price | Take price from structured data; if from DOM, only from the primary price container. |
| "Was" price stored as current, or the reverse | Separate fields; a test fixture for each promo layout. |
| Dollars and cents rendered in separate elements | Parser reassembles from structured value, not text concatenation. |
| Non-breaking spaces, ™/®, mixed case in titles and brands | One canonicalization function applied before any comparison. |
| Tracking parameters create duplicate tasks for one page | Canonical URL before task insertion. |
| Crash at page 300 of 500 | Resume from `fetch_tasks`; completed tasks are never re-requested. |
| Two workers started by accident | Chrome profile lock plus a worker lock file; the second exits immediately. |
| Scraped HTML rendered in the dashboard | Never; only extracted text fields are displayed, as text. |

---

## 6. Normalization (Batteries profile)

### 6.1 Output

Per product, a typed attribute record. Every attribute carries its value, its **source** (`spec_table` | `structured_data` | `title` | `model_decode`), and a flag when sources disagree.

| Attribute | Values | Notes |
|---|---|---|
| `size` | AA, AAA, AAAA, C, D, 9V, N, CR2032, CR2025, CR2016, CR123A, LR44, 23A, …, `other` | Closed vocabulary with alias table (e.g. "9-Volt", "9 V"). |
| `chemistry` | alkaline, lithium_primary, nimh, li_ion, zinc_carbon, silver_oxide, zinc_air, `unknown` | "Lithium" alone is ambiguous between primary and rechargeable; resolve with the rechargeable flag. |
| `rechargeable` | yes / no / unknown | |
| `pack_count` | positive integer or unknown | Cells per sellable unit. |
| `brand` | canonical brand | Alias dictionary. |
| `product_line` | canonical line within brand, or unknown | Curated dictionary built from observed titles. |
| `performance_tier` | economy / standard / premium / unknown | Property of the product line. |
| `capacity_mah` | integer or unknown | Rechargeables only. |
| `is_multi_size` | yes / no | Mixed assortments. |

### 6.2 Rules

- Source precedence: spec table, then structured data, then title. Title parsing is a fallback, never an override.
- Conflict between sources on `size`, `chemistry` or `pack_count`: keep the higher-precedence value, set `attribute_conflict`, and route any match involving the product to review.
- Size tokenization matches longest first with word boundaries (AAAA before AAA before AA). Single-letter sizes (C, D) are accepted from the title only when followed by a battery noun or "-Cell"; otherwise they come from the spec table or stay unknown.
- Pack count patterns to cover: "24-Pack", "24 Pack", "24 Count", "24-ct", "(24-Pack)", "24pk", "Pack of 24". Phrases like "2 packs of 12" multiply. A voltage, capacity or model number is never read as a count (e.g. "9V", "2500mAh", "CR2032").
- Unknown is a valid outcome. Nothing downstream guesses.
- The normalizer has a version. Changing a dictionary or rule bumps it; products are re-normalized from stored `raw_attributes` and titles without any network access.

### 6.3 Scope filter (D4)

`in_scope = true` only when: `size` is in the consumer-cell vocabulary, `is_multi_size` is no, `pack_count` is known, and the product is not a charger, tester, holder, device, power-tool pack, automotive/marine/lawn battery, or battery-plus-device bundle. Out-of-scope products are kept with a `scope_reason` and shown in the products table under a filter, so scope errors are visible.

---

## 7. Matching Engine

### 7.1 Model

- `match_type`: what the relationship is.
  - **exact** — same item: same brand, product line, size, chemistry, pack count. (REQ Tier 1.)
  - **equivalent** — same brand, product line, size and chemistry; pack count may differ; compared per unit. (REQ Tier 2.)
  - **comparable** — different brand; same size, chemistry and rechargeable flag; similar performance tier. (REQ Tier 3.)
- `confidence`: probability that the assigned `match_type` is correct.
- Direction: source is always the self retailer's product; target is a competitor's.

### 7.2 Stages

1. **Blocking.** Candidates for a source product are in-scope, active target products with the same `size`, `chemistry` and `rechargeable`. These are hard constraints: no rule and no LLM verdict can create a match across them.
2. **Deterministic rules**, first that fires wins:

| Rule | Condition | Result |
|---|---|---|
| R1 | Both UPCs present, valid check digits, equal after GTIN-14 normalization | `exact`, 1.00. If `pack_count` values disagree: `needs_review` (one side's data is wrong). |
| R2 | `brand_norm` equal, `model_norm` equal (uppercased, punctuation stripped), pack counts not in conflict | `exact`, 0.97 |
| R3 | Same brand, same known product line, same pack count, model numbers differ | `exact`, 0.90 (retailer-specific model number for the same item) |
| R4 | Same brand, same known product line, pack counts differ | `equivalent`, 0.90 |
| R5 | Same brand, product line unknown on either side | Ambiguous → adjudication |
| R6 | Different brand, both performance tiers known and equal | `comparable`, 0.70 |
| R7 | Different brand, tier unknown or different | `comparable`, 0.50 |

3. **Adjudication** (§8) for ambiguous pairs: R5; any pair involving `attribute_conflict`; model numbers within edit distance 2 but not equal (a signal to look, never to accept).
4. **Fan-out control.** `comparable` pairs are capped at the 3 best targets per source, ranked by tier equality then pack-count closeness. Without the cap every AA alkaline matches every other-brand AA alkaline.
5. **Status assignment.** Rule-derived `exact`/`equivalent`/`comparable` → `auto_accepted`. LLM-derived with confidence ≥ 0.90 → `auto_accepted`; below → `needs_review`. Any conflict flag → `needs_review`.

### 7.3 Why no fuzzy model matching in accepting rules

For batteries, near-identical model numbers usually denote *different* products: adjacent sizes of one line, or pack variants. Edit distance is used only to route a pair to adjudication.

### 7.4 Re-run semantics

- Matching is a function of normalized attributes and `algorithm_version`; re-running with unchanged inputs yields identical rows.
- Upsert on the pair. `approved` and `rejected` rows are never modified by a run.
- An `auto_accepted` pair the current algorithm no longer produces becomes `superseded`, not deleted.
- If a product's normalized `size`, `chemistry`, `pack_count`, `brand` or `product_line` changes after a human decision, the match gets `needs_recheck` and reappears in the review queue with the diff.
- Delisted products keep their matches; comparison ignores them through the freshness rule.

### 7.5 Failure modes

| Failure | Prevention |
|---|---|
| AA matched to AAA of the same line | Blocking on `size` is a hard constraint. |
| Pack variants declared exact | R2/R3 require non-conflicting pack counts; R4 handles the rest. |
| UPC compared as numbers, or 12-digit vs 13-digit forms unequal | Text, normalized to GTIN-14, check digit validated, invalid values discarded. |
| Brand aliases split one brand | Canonical dictionary; unknown brands surfaced in job stats for curation. |
| Cross-brand explosion | Top-3 cap. |
| Rejected pair returns next week | Rejected rows persist and are skipped. |
| Unknown pack count compared anyway | Out of scope by §6.3; cannot be a candidate. |
| Standard line matched to premium line of the same brand | Product line must be known and equal for R3/R4; unknown goes to adjudication. |

### 7.6 Golden set (G9)

After the first successful scrape, label 120–150 pairs through the review UI, stratified: clear exact, pack variants, same-brand different-line, cross-brand, and hard negatives (adjacent sizes, standard vs premium). Export to `tests/golden/`. An evaluation command reports precision and recall per match type, with and without adjudication. This is the only basis for changing thresholds, for judging whether the LLM earns its cost, and for choosing the model (D2).

---

## 8. LLM Adjudicator

**Role:** a bounded classifier for pairs the rules cannot settle. It never creates candidates, never overrides blocking constraints, and its verdicts below 0.90 confidence go to a human.

| Aspect | Design |
|---|---|
| Input | For each of the two products: title, brand, model, normalized attributes with sources, and a whitelisted subset of raw specs. Plus the rule engine's evidence. If the spec subset must be cut to fit, the omission is recorded in the call log; inputs are never silently truncated. |
| Output | Structured output constrained by a JSON schema: relationship (`exact` / `equivalent` / `comparable` / `not_match`), confidence, pack count read for each side, list of differences, short rationale. Validated again by zod, because schema constraints do not cover numeric ranges. |
| Cross-check | If the pack counts or size the model reads disagree with the normalizer, the pair goes to `needs_review` regardless of confidence. A disagreement is evidence of a normalization bug and is counted in job stats. |
| Model | Configurable. Default `claude-opus-5-5`, effort set explicitly to `low` (its default is `medium`). Alternative `claude-haiku-5-5`. |
| Reproducibility | Current models reject `temperature`; determinism cannot come from sampling settings. It comes from the cache: a verdict is stored under (model, prompt version, hash of canonicalized input) and reused. A pair is adjudicated once until its inputs or the prompt change. |
| Response handling | Check `stop_reason` before reading content. `refusal` and `max_tokens` are recorded and the pair goes to `needs_review`. Server-side fallback enabled for the default model. No assistant prefill and no forced tool choice (both rejected by current models). |
| Budget (D2) | Before each call, sum `cost_microusd` for the run; if the cap is reached, remaining ambiguous pairs go to `needs_review` with reason `budget_exhausted`. Hard cap on calls per run as a second guard. |
| Estimated cost | ≤ 200 ambiguous pairs on a first run, ~1,500 input and ~500 output tokens each: about **$3.20** on Opus 5.5 ($4 / $20 per MTok), about **$0.08** on Haiku 5.5 ($0.10 / $0.50). Later runs adjudicate only new or changed pairs. These are estimates until measured. |
| Savings levers | Batch API (50% off, asynchronous) fits because adjudication is not latency-sensitive; add only if cost matters. Prompt caching will likely not engage: the fixed rubric is probably below the minimum cacheable prefix. |
| No API key | Stage completes; ambiguous pairs go to `needs_review` with reason `llm_unavailable`. |
| Untrusted input | Product text is scraped content. It is placed in a delimited data section; the output is schema-constrained; hard constraints and the cross-check bound the damage of any injected instruction to a pair landing in review. |
| Concurrency | 3 in flight; SDK retry defaults for 429/5xx. |

---

## 9. Comparison and KPIs

### 9.1 Freshness (C11)

A comparison uses one observation from each side such that: both have `price_status = ok`; both were observed within 72 hours of each other; both are at most 10 days old when the stage runs; both carry the pinned store id. Otherwise the row is written with `position = not_comparable` and an `exclusion_reason`. All three thresholds are config.

### 9.2 Primary match (G6)

Per self product and competitor, among matches with status `auto_accepted` or `approved` whose target has a fresh observation, pick by: match type (`exact`, then `equivalent`, then `comparable`); then pack ratio closest to 1; then higher confidence; then lower target id as a deterministic tie-break.

### 9.3 Price math

- Competitor equivalent price for our pack = competitor price × our pack count ÷ competitor pack count, rounded half-up to the cent, in integer arithmetic.
- Gap = our price − competitor equivalent price, in cents and in basis points of the competitor equivalent.
- `parity` when |gap| is under 1% (config), else `cheaper` or `pricier`.
- **Pack-ratio caveat:** larger packs carry a bulk discount, so a 4-pack is always "pricier" per cell than a 48-pack. Comparisons with pack ratio outside 0.5–2× are shown but flagged and excluded from KPIs and recommendations.
- **Category benchmark** (REQ Tier 4): for self products with no eligible match, show the median competitor unit price for the same size + chemistry + rechargeable block. Display only.

### 9.4 KPI definitions (G7)

Population unless stated: in-scope, active self products with a comparable row based on an `exact` or `equivalent` primary match within pack-ratio bounds.

| KPI | Definition |
|---|---|
| **Coverage** | Population size ÷ all in-scope active self products. Also reported including `comparable`. |
| **Price index** | 100 × Σ(weight × our price) ÷ Σ(weight × competitor equivalent price). Reported unweighted (weight = 1) and volume-weighted (weight = simulated weekly units). A ratio of sums, so low-priced items do not dominate through noisy percentages. |
| **Win rate** | Share of the population where position is `cheaper`. Parity share reported separately. |
| **Match distribution** | Counts by match type and by status. |
| **Opportunity size** | Σ over recommendations of (recommended − current) × simulated weekly units. **Assumes volume does not respond to price and uses simulated volume.** Labelled as such in the UI. An elasticity parameter belongs to Phase 3. |

KPIs are written to `pipeline_runs.kpis` so history survives later logic changes.

---

## 10. Recommendation Engine

Pure function of (comparison, cost, strategy config). Same inputs, same output.

### 10.1 Eligibility (D5, D11, D12)

All must hold, else `hold` with a reason code: match accepted; match type allowed by the strategy; confidence ≥ threshold; pack ratio within bounds; comparison fresh; competitor in stock; self product has a cost row; current price known. A competitor promo does not block; it is flagged in `constraints_applied`.

### 10.2 Definitions (D6)

- Margin = (price − unit cost) ÷ price.
- Floor price = smallest cent price whose margin is ≥ the floor (rounded **up**).

### 10.3 Algorithm

1. **Target** from strategy applied to the competitor equivalent price: `match` → equal; `beat_pct` → reduced by the percentage; `beat_abs` → reduced by the amount.
2. **Feasible interval.** Lower bound = max(floor price, current × (1 − max change)). Upper bound = current × (1 + max change). If the floor lies above the upper bound (we are currently priced below floor), the interval collapses to the floor price and the row is flagged `below_floor_now`. If `allow_increase` is off, the upper bound is the current price.
3. **Clamp** the target into the interval.
4. **Price ending.** Among allowed endings inside the interval, choose the one nearest the clamped target; for beat strategies prefer the nearest at or below it. If no allowed ending falls inside the interval, keep the clamped value and flag `ending_skipped`.
5. **Dead-band.** If the result differs from current by less than max(5¢, 1%), the action is `hold`.
6. Record every step that changed the number, in order, in `constraints_applied`.

**Precedence when constraints conflict:** margin floor, then max change, then price ending, then strategy target.

### 10.4 Invariants (property tests)

- Recommended price is never below the floor price.
- Recommended price is inside the max-change band unless `below_floor_now`.
- Stability: feeding the recommended price back as the current price, with everything else unchanged, yields `hold` or a further step in the same direction toward the same target. The target is derived from the competitor, never from our own current price, so repeated runs converge and do not ratchet.
- All intermediate and final values are integer cents.
- A `hold` never changes the price.

---

## 11. Simulated Cost and Volume (G14)

- Generated **once per self product**, on first appearance, and never regenerated automatically.
- Deterministic: a PRNG seeded from a global seed plus the product's `external_id`. Adding products never changes existing rows.
- Unit cost = first-observed price × (1 − margin drawn from a distribution chosen by performance tier). The basis price is stored. Because cost is fixed while price moves, margins change over time and the floor can bind.
- Weekly units drawn from a long-tailed distribution scaled by pack size and brand tier.
- Flow: generator writes `data/simulated/costs.<category>.csv`; an importer validates and loads it into `product_costs`. The CSV is the editable artefact REQ asks for; the table is what queries join. Re-import is idempotent.
- Every screen showing margin, cost or opportunity carries a "simulated" marker.

---

## 12. Pipeline Orchestration

### 12.1 Stages and stepper mapping (C6)

| Stepper step | Jobs behind it | Done when |
|---|---|---|
| **Categories** | none (configuration state) | Category active, with entry URLs for both retailers and both stores pinned |
| **Scrape** | `acquire` + `extract` + `normalize`, per retailer | Both retailers `succeeded`, or `partial` above threshold |
| **Match** | `match` | Job succeeded. Shows the count awaiting review; review does not block. |
| **Compare** | `compare` | Comparisons and KPIs written |
| **Recommend** | `simulate_costs` (first run only) + `recommend` | Recommendations written |

A run advances automatically when a stage succeeds. Each stage can also be re-run alone from the stepper.

### 12.2 Partial success

An acquire job with ≥ 90% of tasks `done` ends `partial` and the run continues with a visible warning. Below 90% the run stops and waits for a decision (resume, or continue anyway). `blocked` always stops the run.

### 12.3 Job runner

- **Claim:** one atomic statement moves the oldest `queued` job to `running` and stamps `locked_by` and `heartbeat_at`. A job is not claimable while another job for the same retailer is `running`, or while that retailer is in block cooldown.
- **Heartbeat** every 10 s. On worker start, `running` jobs with a heartbeat older than 60 s are returned to `queued` (attempt + 1), or `failed` after 3 attempts. Acquire jobs resume from `fetch_tasks`.
- **Cancel:** the web process sets `cancel_requested`; the worker checks between tasks and ends the job `cancelled`.
- **Shutdown:** on interrupt, the worker finishes the page in flight, releases the job to `queued`, closes the browser.
- **Idempotency:** every stage writes by upsert on natural keys or scopes its rows to (`pipeline_run_id`, key). Re-running a stage for the same run replaces that run's derived rows inside one transaction per batch.

### 12.4 Progress in the dashboard

The stepper polls a small status endpoint every 2 s while any job is `queued` or `running`, and stops polling when idle. Server-sent events are unnecessary at this scale.

### 12.5 Scheduling (G11)

Phase 0: manual. The worker exposes a one-shot "run pipeline for category" command so a system scheduler can call it in Phase 2. On a laptop, runs will be missed and unevenly spaced; trend calculations therefore use `observed_at` and the dashboard shows "last successful run N days ago" rather than assuming a weekly grid.

---

## 13. Dashboard (Phase 0)

| Route | Content |
|---|---|
| `/` Pipeline | Five-step stepper for the latest run with per-step status, counts, duration and errors; start/cancel/re-run controls; run history. |
| `/categories` | Tree, active toggle, priority, entry URLs per retailer, store pin status. |
| `/products` | Table of both retailers' products. Filters: retailer, brand, size, chemistry, scope, price status. Row detail: normalized attributes with sources, raw specs, price history, matches. |
| `/matches` | Review queue (`needs_review`, `needs_recheck`) as side-by-side pairs with attribute diff, evidence, LLM rationale; approve / reject / change type. Second tab: all matches. Export as golden set. |
| `/compare` | KPI tiles; table of self products with primary match, both prices, competitor equivalent price, gap, position, exclusion reason. |
| `/recommendations` | Sortable table: current, competitor equivalent, recommended, action, margin before/after, constraints applied. Row detail shows the full derivation. CSV export. |
| `/settings` | Read-only: active strategy config, thresholds, algorithm versions, LLM spend for the last run. |

Implementation rules: server components read through repositories; mutations are server actions with zod-validated input; table state (filters, sort, page) lives in URL search params, validated server-side; pagination is server-side; every page has a real empty state that names the pipeline step that will fill it. Route handlers return the standard `{ success, data, error, meta }` envelope.

---

## 14. Cross-Cutting Concerns

### 14.1 Configuration

One env schema validated at process start: database path, data directory, LLM model, LLM run cap, optional API key, global simulation seed. Tunable thresholds (freshness, pacing, confidence, pack-ratio bounds) live in one typed defaults module and are snapshotted into `pipeline_runs.config_snapshot` at run start. No threshold appears as a literal inside logic.

### 14.2 Errors

Typed error codes per stage (`blocked`, `wrong_store`, `parser_drift`, `robots_disallowed`, `budget_exhausted`, `schema_mismatch`, …). Stage runners catch at the task boundary, record the code and a human-readable detail on the task or job, and continue or stop per §12.2. Nothing is swallowed; nothing fails silently into an empty table.

### 14.3 Logging

Structured logger writing JSON lines to `data/logs/`, one file per worker session, with job and task ids on every line. No `console.log`. API keys and cookies are never logged; request/response bodies are logged only for the LLM (which contains public product text).

### 14.4 Security

| Concern | Control |
|---|---|
| Dashboard reachable from the LAN | Bind to loopback (D15). |
| API key leakage | `.env.local`, gitignored, validated at startup, never sent to the client, never logged. |
| Browser profile contains session cookies | Under `data/`, gitignored. |
| Scraped content committed or redistributed | `data/` gitignored. Test fixtures are trimmed to the fields parsers need. |
| Navigation to arbitrary hosts via scraped links | Host allowlist (§5.5). |
| Stored XSS from product text | Rendered as text only; no raw HTML injection; images loaded only from allowlisted retailer CDN hosts or omitted. |
| CSV formula injection in exports | Prefix cells beginning with `=`, `+`, `-`, `@` with an apostrophe. |
| SQL injection | Parameterized queries through the ORM; sort/filter columns mapped from a whitelist, never interpolated. |
| Server action input | Zod-validated; ids checked for existence before mutation. |
| Prompt injection via product text | §8, "Untrusted input". |

### 14.5 Testing

Per the project testing rules: tests first, ≥ 80% coverage, unit + integration + E2E.

| Layer | What | Notes |
|---|---|---|
| Unit | Money, GTIN, text canonicalization, every normalizer rule, every matching rule, primary-match selection, KPI formulas, pricing | Table-driven cases from real titles. `src/core` target is ≥ 95%. |
| Property | Pricing invariants (§10.4); comparison antisymmetry; normalizer idempotence | fast-check. |
| Parser | Each extractor against sanitized fixture snapshots: normal, promo, out of stock, hidden price, range price, delisted redirect, wrong store, block page | Fixtures come from the spike. A new site layout becomes a new fixture before the parser changes. |
| Integration | Repositories against a temporary SQLite file with real migrations; job runner with a fake page source (claim, heartbeat, resume, cancel, partial); upsert merge policy; LLM client against recorded responses; budget guard | No network. |
| E2E | Dashboard against a seeded fixture database: stepper states, match approve/reject, recommendations sort and export | Playwright test runner. Never touches retailer sites. |
| Evaluation | Golden-set precision/recall | Separate command; gate on Phase 0 exit criteria. |

**Live retailer sites are never a test dependency.** A manual smoke command (one listing page, one detail page per retailer) exists for checking parsers against production, run by hand.

---

## 15. Implementation Plan

Each phase follows the project workflow: tests first; code review after writing; security review before commit; conventional commits. Sizes are relative (S ≈ a session, M ≈ a few, L ≈ many).

### P0.0 — Feasibility spike and fixtures · S · **gate**

Throwaway work; nothing here ships. Purpose: replace every *(confirm in spike)* with a fact.

1. Read both retailers' Terms of Use; record the decision to proceed.
2. In an ordinary Chrome window, open Lowe's `robots.txt`; save it. Confirm battery listing and product paths are not disallowed.
3. Identify the battery category browse URLs for each retailer that fall within D4. For Home Depot, confirm none use `Ntt-`/`Ntk-` or `/s/`.
4. Pick and pin the two stores (D3).
5. With Playwright driving installed Chrome (headed, persistent profile, 10 s gaps): load 2 listing pages and 5 product pages per retailer. Record for each: loaded or blocked; which structured data is present; where item id, price, was-price, availability, store id, brand, model, UPC, seller and spec table can be read.
6. Record: products per listing page, reported total, pagination mechanism, whether listing data includes price and availability.
7. Save every page as a fixture, including at least one promo, one out-of-stock and one multi-size product.

**Exit:** a one-page findings note with the acquisition mode per retailer (`browser` / `assisted` / `import`), a field-source map per retailer, and the fixture set. **If neither `browser` nor `assisted` works for Lowe's, stop and re-plan before P0.3.**

### P0.1 — Foundation (REQ 0a) · M

1. Initialise git; add ignore rules for `data/`, env files, browser profile.
2. Scaffold Next.js (TypeScript, Tailwind, App Router) around the existing files (§1.4); initialise shadcn/ui.
3. Tooling: strict TypeScript, lint with module-boundary rule, Vitest with coverage threshold, Playwright test runner.
4. Env schema; shared loader used by both processes.
5. `src/core/money`, `gtin`, `text`.
6. Schema for all §4 tables; generated migration; connection factory with pragmas; startup migration check.
7. Repositories for retailers, categories, retailer_categories.
8. Idempotent seed: two retailers, Batteries tree, entry URLs and store ids from the spike, default strategy config.

**Exit:** fresh clone → install → migrate → seed → tests green. Seeding twice changes nothing. Foreign keys verifiably enforced (a test inserts an orphan and expects failure).

### P0.2 — Dashboard shell and job runner (REQ 0b) · M

1. Layout: sidebar, main area, all §13 routes with empty states.
2. Job runner (§12.3) with a no-op stage; worker entry and one-shot CLI.
3. Pipeline run creation, stage advancement, cancel.
4. Stepper wired to real job state through the polling endpoint.
5. Categories page: list, priority, active toggle.
6. Dev command that starts web and worker together.

**Exit:** starting a run from the UI drives a no-op job through every state; killing the worker mid-job and restarting resumes it; cancel works; E2E covers the stepper.

### P0.3 — Acquisition framework and Lowe's (REQ 0c) · L

1. Page-source interface; `import` implementation first (drives tests from fixtures).
2. Snapshot store with content hashing.
3. Politeness controller, robots evaluator, host allowlist, block detector.
4. `browser` (and `assisted`, if the spike calls for it) implementation.
5. Acquire stage: discover, detail, resume, partial/blocked outcomes.
6. Lowe's listing and detail extractors; store check; drift canary.
7. Extract stage: products upsert with merge policy; price observations.
8. Products page with filters and row detail.

**Exit:** a real Lowe's batteries run completes in the mode chosen in P0.0; an interrupted run resumes without re-fetching; every extractor passes its fixtures; an injected block page stops the job as `blocked`.

### P0.4 — Home Depot (REQ 0d) · M

Extractors and fixtures for Home Depot; retailer config; products page shows both retailers. Framework changes should be near zero; if they are not, the abstraction is wrong and is fixed here.

**Exit:** as P0.3, for Home Depot.

### P0.5 — Normalization · M

Can start after P0.0, in parallel with P0.3/P0.4, working from fixtures.

1. Batteries profile: vocabularies, alias tables, extractors with source tracking.
2. Brand and product-line dictionaries, seeded from titles observed in the spike and extended after the first full scrape.
3. Scope filter with reason codes.
4. Normalize stage; versioning; re-normalize command.
5. Job stats: unknown brands, unknown lines, conflicts, out-of-scope counts.

**Exit:** exit criterion 2 (≥ 95% of in-scope products have size, chemistry, pack count); a hand-audited sample of 50 products per retailer has no wrong `size` or `pack_count`.

### P0.6 — Matching and review (REQ 0e) · L

1. Blocking, rules R1–R7, fan-out cap, status assignment.
2. Match stage with re-run semantics (§7.4).
3. Review UI; golden-set export.
4. Label the golden set; evaluation command.
5. Adjudicator (§8): schema, prompt, cache, budget guard, cross-check, no-key path.
6. Evaluate rules-only vs rules + adjudication, and Opus vs Haiku if D2 is open.

**Exit:** exit criterion 3; re-running the stage produces zero row changes; a rejected pair stays rejected across a re-run; with no API key the stage succeeds.

### P0.7 — Compare, costs, recommendations (REQ 0f) · M

1. Simulated cost generator, CSV writer, importer.
2. Compare stage: freshness, primary match, price math, KPIs.
3. Pricing engine: strategies, feasible-interval solver, dead-band; property tests.
4. Recommend stage; default strategy (beat by 5%, 15% floor, ±15% max change, endings .97/.99).
5. Compare and recommendations pages; CSV export.

**Exit:** exit criteria 4 and 5; KPI values reproduce by hand on a ten-row fixture.

### P0.8 — Second run and hardening · S

Run the pipeline a second time a week later in listing-refresh mode. Verify exit criterion 6, price history rendering, delisting behaviour, the listing-vs-detail audit, and total requests per retailer against the §5.3 estimate. Fix what the second run exposes. Update `REQUIREMENTS.md` with the confirmed decisions from §1.5.

### Dependencies

P0.0 gates P0.3. P0.1 → P0.2 → P0.3 → P0.4. P0.5 needs only P0.0 and P0.1. P0.6 needs P0.4 and P0.5. P0.7 needs P0.6. P0.1 and P0.2 are safe to build before the spike result is in, but not before D1–D6 are confirmed.

---

## 16. Risk Register

| Risk | Likelihood | Impact | Mitigation | Trigger to re-plan |
|---|---|---|---|---|
| Lowe's blocks automated navigation | High | High | Spike first; `assisted` and `import` modes; fixtures | Neither `browser` nor `assisted` works |
| Retailer blocks mid-project | Medium | High | Stop-and-cool-down; listing-only weekly refresh keeps volume low | Two consecutive weekly runs `blocked` |
| No UPCs; low exact-match overlap | High | Medium | `equivalent` rule; coverage reported by type | Coverage (exact + equivalent) under 30% |
| Listing pages lack price or availability | Medium | Medium | Fall back to detail pages weekly (higher request volume) | Spike finding |
| Site redesign breaks a parser | High | Medium | Structured-data-first; drift canary; snapshots allow re-parse | Canary trips |
| Normalization errors poison matching | Medium | High | Source tracking, conflict flags, LLM cross-check, golden set | Golden precision below gate |
| LLM cost creep | Low | Low | Cache, per-run cap, optional | Cap hit two runs in a row |
| Irregular run spacing distorts trends | High | Low | Use `observed_at`; show last-run age | — |
| Store context silently changes | Medium | High | Per-page store verification | `wrong_store` abort |
| Legal/ToS exposure | Medium | High | Public pages, logged out, low volume, no evasion, robots compliance; your ToS review | Any takedown or explicit block notice |
| Scope creep into Phase 1 before Phase 0 exit | High | Medium | Exit criteria in §2 are the gate | — |

---

## 17. Open Items for Joyce

1. Confirm or change D1–D6 (§1.5).
2. Choose the metro and the two stores (D3).
3. Read the two Terms of Use pages and decide whether to proceed (P0.0 step 1).
4. Decide whether the app is scaffolded at the repository root or in a subdirectory (§1.4).
