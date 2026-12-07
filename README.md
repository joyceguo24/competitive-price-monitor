# Pricing Intelligence

An AI-assisted competitive pricing agent. It collects shelf prices from one retailer's product pages and from a nearby Home Depot store, matches the same or comparable items across brands, model numbers and pack sizes, and recommends price cuts and rises with their effect on weekly margin. Categories: batteries, trash bags, light bulbs and power tools. It runs locally for a single user.

> **Disclaimer:** This is an independent personal research project. It is not affiliated with, endorsed by or commissioned by Fleet Farm or The Home Depot. The tool reads only publicly available product pages, follows `robots.txt` and waits 5 seconds between requests. Costs and sales volumes are simulated, so every recommendation is illustrative and does not reflect either company's pricing.

The tool takes the seat of a retailer's pricing team. In that role, "our" prices are **Fleet Farm's** public prices, read from its own product pages, compared with Home Depot store 4928 in East Appleton, Wisconsin (decision 21 of `REQUIREMENTS.md`). An earlier mode that took Lowe's prices from hand-entered sheets is still available (`SELF_RETAILER=lowes`).

**How a run works:** collect prices from both retailers, extract each product, normalize its brand, size and pack count, match products across the two retailers (by barcode, by model number, by attributes, and optionally by Claude for pairs the rules cannot settle), add simulated costs, compare prices, and recommend changes under a pricing strategy. The dashboard shows each step, the matches to review, the price comparison and the recommendations.

- What it must do: [`REQUIREMENTS.md`](REQUIREMENTS.md)
- Dated notes on each build step and each real run: [`docs/STATUS.md`](docs/STATUS.md)
- What the feasibility spike found: [`docs/spike/P0.0-findings.md`](docs/spike/P0.0-findings.md)
- License: [MIT](LICENSE)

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

Press **Start run** on the home page. The sample is small (a few battery pages from each retailer), but it goes through every step, from collecting to recommending.

### Run it on live prices

Live runs need your own keys. Nothing is shared, and the repository holds no key.

| Key | Needed for | Where to get it |
|---|---|---|
| `SERPAPI_KEY` | Home Depot prices. Required for a live run. | [serpapi.com](https://serpapi.com/manage-api-key). The free plan gives 250 calls a month; one battery run uses about 44. |
| `ANTHROPIC_API_KEY` | Optional. Claude decides pairs the matching rules cannot settle. Without it, those pairs wait for a person on the Matches page. | [console.anthropic.com](https://console.anthropic.com/). Spending is capped per run by `LLM_RUN_CAP_USD` (default $5). |

Fleet Farm's pages are read directly and need no key.

```bash
cp .env.example .env.local   # then fill in SERPAPI_KEY, and ANTHROPIC_API_KEY if you want it
npm run setup
npm run dev
```

`.env.local` is ignored by git. Never commit a real key.

## How the app runs

The app has two processes. The **dashboard** shows pages and queues work. The **worker** does the work, one job at a time. `npm run dev` starts both and stops both. If only the dashboard is running, a started run waits and the Pipeline page says the worker is not running.

Only one worker works at a time. The working one holds a lease in the database and renews it every 10 seconds; every write it makes to a job is refused once it no longer holds the lease. If the worker is killed, the next one to start puts the interrupted job back in the queue (three attempts, then the job fails). A job that runs longer than 30 minutes is stopped and failed.

The dashboard has no sign-in, so it listens on this computer only (`127.0.0.1`).

## Collecting Fleet Farm prices

Fleet Farm's prices are read from its own product pages (decision 21 of `REQUIREMENTS.md`, Finding 7 of the spike note). Its terms of use ban no automated access, its `robots.txt` allows the product pages and the sitemap, and its pages answer a plain request sent under the tool's own name. A run needs no key and spends nothing.

| Rule | What happens |
|---|---|
| robots.txt | Read at the start of every run, and every request, and every redirect, is checked against it. A group for `price-research-check` (with or without its version) is ours; otherwise the `*` group applies. A `Crawl-delay` longer than the pace below is kept; one longer than 30 seconds stops the job rather than be ignored. A file that cannot be read (a server error, a timeout) stops the job before anything else is asked for; one that does not exist forbids nothing. |
| Which pages | Fleet Farm's category listings load through `/api/`, which `robots.txt` closes, so the pages come from the sitemap: an index of 30 files listing about 140,000 product pages. A page whose address names a consumer battery is read; one that names a charger, a light, a vehicle or tool battery, or a fence energizer is passed by (`src/core/sources/fleetfarm-catalog.ts`). That picks about 150 pages; the normalizer's scope rules then set aside what is not a battery we compare. |
| Sitemap | Read again once the last reading is a week old; a run in between uses the archived reading, so it makes about 150 requests rather than 180. |
| Pace | One request at a time, at least 5 seconds after the last answer, under the user agent `price-research-check/0.1`. No cookies are kept and no request is disguised. A redirect is followed only within `www.fleetfarm.com`, on its standard port, to a page `robots.txt` allows; a page that redirects elsewhere, or that answers for another product, is noted as such and not kept. |
| Size | A page is read as it arrives and dropped once it passes 5 MB unpacked, whatever size it declared. |
| A refusal | HTTP 401, 403 or 429, a bot check or a waiting room stops the job at once, marks the run as waiting for a decision, and leaves Fleet Farm alone for a day. Nothing is retried around it. |
| Failures | A page that is gone (404) is noted and the run carries on. After three requests in a row go unanswered (a timeout, a dropped connection, a server error) the job stops asking; the rest wait for a later run. |
| Time | A job that has run for 25 minutes asks for nothing more and ends with what it has; the pages not read wait for a later run. A full run takes about 20 minutes. |
| Price | The JSON-LD `Product` of each page: the online price, the stock, the barcode (GTIN), the model number and the brand. The pages name no store. A page that sells several variants at a low and a high price has no single price, and is recorded as a price range; a page with no product data is recorded as showing no price. |
| Parser check | If fewer than 8 product pages in 10 carry product data, the job fails as `parser_drift` and writes nothing. A page the parser cannot cope with counts as unreadable and costs only itself. A page that has lost its product data leaves the barcode, brand and model on file as they were. |
| Archive | Every answer is saved under `data/raw/fleetfarm/` before it is used, compressed, so a run can be parsed again with `npm run pipeline:reparse` without a request. |
| Budget | Requests to Fleet Farm are never counted against the data API's monthly calls. |

Fleet Farm's licence is for "personal, noncommercial use", which fits this private tool. Read its terms (fleetfarm.com, "Terms of Use", last updated 7 January 2022) and its `robots.txt` again before widening what is collected.

## Collecting Home Depot prices

Collection needs a SerpApi key in `.env.local` (`SERPAPI_KEY=`). Without one, the Home Depot collection job fails with `missing_api_key` and nothing is called.

One run makes about 20 search calls (one "batteries" search, 24 products a page, paged to the end) and up to 25 product calls for items that have never had one. The remaining product calls are made by later runs. Compared products that are missing an attribute get theirs first, then those with no known brand, because the product call is the only source of a specification table, and of a brand the search left out. To spend more calls in one run, set `SERPAPI_MAX_DETAIL_CALLS_PER_RUN` in `.env.local`.

| Rule | What happens |
|---|---|
| Store | Every call is pinned to store 6891. A response for any other store stops the job as `wrong_store` and nothing from it is used. |
| Budget | The job counts its calls for the calendar month and asks SerpApi what the account has left. If a run needs more than is left, it does not start: the job ends as `budget_exhausted` and the run waits for a decision. |
| Pacing | At least 2 seconds between calls, and under 50 calls an hour. |
| Resume | Every response is saved under `data/raw/` before it is used. A run that was interrupted continues from the calls already saved and never repeats one. |
| Failures | A timeout or server error is retried twice. Prices come from the search pages: if at least 9 search pages in 10 succeeded, the run continues, with a warning when any call failed; otherwise it stops for a decision. A search stops after three failed pages in a row, and no product calls are spent on a run that lacks its search pages. Product calls stop for the run after three failed in a row; those products are tried again in a later run. |
| Time | A collect job that has run for 20 minutes makes no further call, so a provider that answers slowly cannot hold it until the 30-minute job limit fails the run. If the search pages are in hand, the run goes on with their prices (`out_of_time`, "Done, with gaps") and the product calls wait for a later run. If the search itself ran out of time, the run stops for a decision; the pages it saved can still be parsed with `npm run pipeline:reparse`. |
| Parser check | If fewer than 9 products in 10 can be read, or more than 1 in 5 comes without a price, the job fails as `parser_drift` and writes nothing. |
| Stock | When store 6891 has none, Home Depot reports a nearby store's stock instead. That is recorded as out of stock at store 6891, not as in stock. If most product responses in a run report another store's stock for products the search shows at store 6891, the job fails as `wrong_store`. |
| Delisting | A product missing from two complete searches in a row is marked delisted. A search that was cut short, came back empty or held an unreadable product delists nothing, and a change that would delist more than 1 active product in 5 at once is held back and reported. |
| Re-parsing | Every response is kept, so a run can be parsed again without a new call: `npm run pipeline:reparse -- <run number>`. This also recovers the prices of a run whose collection failed part-way. Parsing an older run again never overwrites newer values. |

## Importing Lowe's prices

Lowe's prices are typed into a spreadsheet by hand. No code here reads lowes.com.

1. Put the store number in `.env.local` (`LOWES_STORE_NUMBER=`) and run `npm run setup`.
2. Copy `data/lowes-batteries-template.csv`, fill in one row per product and date, and save it as **CSV UTF-8** into `data/import/lowes/`. Any file name ending in `.csv` works.
3. Start a run. The first two jobs read every sheet in the folder.
4. Open the run from the run history on the Pipeline page. It lists each sheet, how many rows were imported, and every row that was left out, with its line, its column and the reason.

| Rule | What happens |
|---|---|
| Bad rows | A row is checked on its own. A bad row is reported and left out; the good rows are imported. Nothing in a row is corrected or guessed. |
| Store | Every row must carry the store number from `.env.local`. A row for another store is left out. |
| Limits | A price must be between $0.50 and $1,000, a date cannot be in the future, and an item can appear once per date. A sheet can hold 5,000 rows and 2 MB; the folder can hold 20 sheets. The run page lists up to 200 problems per sheet. |
| Whole sheet | A sheet whose columns do not match the template, or with an unclosed quotation mark, is refused as a whole and the run page says why. |
| Importing twice | A sheet is recognized by its content. The same sheet is skipped on later runs, under any file name, and changes nothing. |
| Reading again | A sheet is read once. If the store number in `.env.local` was wrong and every row was left out, fix it, run `npm run setup`, and the next run reads the sheets again. For any other problem, correct the sheet and save it: a changed sheet is a new sheet. |
| One store | A database holds one Lowe's store. Once prices are on file, a run with a different store number fails as `other_store` and changes nothing. Use a separate database (`DATABASE_PATH`) for another store. |
| Next week | Add the new week as a new file, or add rows to the same file. Rows already on file are counted as unchanged; only the new dates add prices. Sheets stay in the folder and are never moved or deleted. |
| Corrections | A different price for an item and date already on file replaces the earlier one. The earlier one is kept, marked as replaced, and the run page reports the change. Make a correction in the sheet that holds the row: the sheet saved last wins, so an older sheet saved again with the old price puts the old price back. |
| Two sheets that disagree | If two sheets read in the same run give different prices for one item and date, the second one's row is left out and the run page names the other sheet. Make them agree and save the one you changed. |
| Large moves | A price more than half away from the item's previous price (or, for a date filled in later, from the next one) is imported and marked "Needs confirmation" on the run page and in the product's price history. The Collect step then says there is something to check. Confirming a price in the dashboard is not built yet. |
| Made-up rows | Item numbers starting `SIM-` are development data. They are refused in `data/import/lowes/`. |

Excel changes what is typed unless the cells are text. Before typing, select the whole sheet and set the format to **Text**. Otherwise a date such as `2026-11-24` is saved as `11/24/2026`, and a barcode or store number loses its leading zero; those rows are then left out.

### Made-up Lowe's data

Until real Lowe's prices are entered, the worker can use made-up ones. Set `LOWES_IMPORT_SOURCE=simulated` in `.env.local`. The worker then reads only `data/simulated/lowes-batteries-simulated.csv`, takes only `SIM-` rows from it, and never opens `data/import/lowes/`. Every product from it is labelled "Simulated" in the dashboard, and any result computed from it says nothing about Lowe's real prices.

Real and made-up Lowe's prices are refused in the same database: the job fails as `mixed_data`. To switch to real prices later, start a new database (a new `DATABASE_PATH`, then `npm run setup`) and set `LOWES_IMPORT_SOURCE=folder`.

## Normalizing products

After prices are collected, each product gets a typed record: size, chemistry, whether it is rechargeable, cells per pack, brand, product line and tier. Normalizing reads only what is already stored (title, brand, model number, specification table). It calls nothing.

| Rule | What happens |
|---|---|
| Sources | The specification table is used first, then a typed field from the retailer (pack quantity, brand), then the title. The title only fills a gap; it never overrides. |
| Conflicts | When two sources disagree on size, chemistry or pack count, the higher one is kept, the product is marked, and any match involving it will go to review. |
| Unknown | A value no source gives stays unknown. Nothing is guessed. A plain "lithium" is settled only by whether the cell is rechargeable. |
| No brand | A brand field that says "Unbranded" names no brand. The product then has none, unless a known brand opens its title. What the retailer wrote is kept and shown as collected. |
| Pack count | Read from wording such as "24-Pack", "24 Count", "24 per Pack", "Value Pack 48" or "2 packs of 12". A total beats a pack size: "(36-Pack), 2-Pack, 72-Count" is 72. A voltage, capacity or model number is never read as a count. With no count anywhere, the count is 1 and marked as assumed. |
| Inferences | Three sources only fill a gap and never override: a size name that fixes the chemistry (CR is lithium), a model number whose prefix is known (Energizer E91 is an alkaline AA), and the product line (Coppertop is alkaline). |
| Scope | A product is compared unless a rule names what else it is: a charger, a set sold with a charger or device, an accessory, a device, a power-tool battery, a vehicle or lead-acid battery, a battery pack made for one device, a pack of several sizes, or a size that is not compared. Those products are kept, with the reason. |
| Complete | A compared product needs a known size, chemistry, rechargeable flag and pack count to be matched. If fewer than 95 in 100 have them, the job ends "Done, with gaps". |

On the Products page, "Products to list" switches between compared products (the default), products not compared (with the reason on each row), and compared products missing an attribute. The search box finds a product by its title, item number, model or brand; every word must be found. Opening a product shows each attribute, where it was read, and any source that disagreed.

The rules and dictionaries are in `src/core/normalize/`: brands and lines in `brands.ts`, model prefixes in `model-decode.ts`, scope rules in `scope.ts`. After changing one, bump `NORMALIZER_VERSION` in `version.ts` and run `npm run pipeline:renormalize -- <run number>`. Every collected title and its expected result is in `tests/fixtures/normalize/golden.tsv`; a change that moves any row fails the tests until the row is corrected.

## Categories

Each root category names a **profile** (`categories.matching_profile`), which says how its products are picked from Fleet Farm's sitemap, read, matched, grouped and named. Batteries are read as described above (`src/core/normalize/`). The categories added on 4 December 2026 each have a folder of their own in `src/core/profiles/`, whose `index.ts` puts the pieces together, and they are seeded only when Fleet Farm's prices are ours.

Every profile writes the same attribute record, so matching, comparing and pricing work alike for all of them. Matching reads three keys, kept under the names batteries gave them; each profile says what they hold:

| Profile | `size` | `chemistry` | `rechargeable` | Priced per |
|---|---|---|---|---|
| `batteries` | cell size (AA) | chemistry (alkaline) | rechargeable or not | cell |
| `trash_bags` | capacity (`13_gal`) | bag type (kitchen, contractor, lawn and leaf…) | closure (drawstring, flap tie…) | bag |
| `light_bulbs` | shape and base (`a19_e26`) | brightness, as the watts it replaces (`60w`) | light colour (`2700k`) | bulb |
| `power_tools` | tool (hammer drill, impact driver, battery…) | voltage class (`18_20v`: M18 and 20V MAX) | kit or bare tool; a battery's amp-hours; a charger's ports | item |

| Rule | What happens |
|---|---|
| Same item | A barcode or a brand and model number make the same item in every category. Batteries, bags and bulbs also pair as the same item when one brand's line, all three keys and the pack count agree. A power tool line holds many tools, so there the attributes make a similar product at most. |
| Identifier against attributes | A battery paired by its barcode or model number goes to a person when a size, chemistry or pack count is unknown or differs. In the other categories a title says less, so only a key read differently on the two sides, or a pack count missing or different, sends the pair to a person. |
| A product another category set aside | It moves to the category whose search lists it now. A tool battery that the battery search found, and that batteries leave out, belongs with power tools once their search finds it. |
| Versions | Each profile has its own normalizer version (`version` in its `index.ts`). Raising one reads that category's products again on its next run; the batteries' records are never rewritten by another profile. |
| Golden set | Batteries only. |

The pages show one category at a time: a "Category" choice under each page's heading, and `?category=<slug>` in the address. With one category, as in Lowe's mode, nothing changes. Adding a category means a profile folder (a page filter for Fleet Farm's sitemap, a normalizer, labels and groups), its entry in `src/core/profiles/registry.ts` and `PROFILE_IDS`, the root category and its Home Depot searches in `src/config/seed-data.ts`, and caps in `DEFAULTS.serpApi.categoryLimits`.

## Matching products

The Match step pairs each of our products with the competitor's, from the normalized attributes. It calls nothing unless the adjudicator is switched on (see below).

| Rule | Pair | Result |
|---|---|---|
| R1 | Same barcode | Same item, confidence 1.00 |
| R2 | Same brand and model number, pack counts not in conflict | Same item, 0.97 |
| R3 | Same brand, product line, size, chemistry and pack count | Same item, 0.90 |
| R4 | As R3 with a different pack count | Same product, another pack size, 0.90 |
| R5 | Same brand, size and chemistry, but the product line of one or both is not known | Not settled: goes to the adjudicator, or to a person |
| R6, R7 | Another brand of the same size and chemistry (R6 when the tier is the same) | Comparable, 0.70 or 0.50, at most three per product of ours |

| Rule | What happens |
|---|---|
| Who is matched | Products on sale, not sold by a third party, compared (in scope) and with every attribute known. A product with an unknown size or chemistry is never paired by attributes. |
| No brand | A product with no known brand is paired by barcode only. A brand field that says "Unbranded" counts as no known brand. It is not known to be another brand, so it is not offered as a comparable: it may be our own brand. The Match job says how many such products there were. One that has not had its product call yet gets it ahead of products that lack nothing; the call is made once. |
| Doubt goes to a person | A pair goes to review when an identifier matches but size, chemistry or pack count disagree, when a product was marked with a conflict while normalizing, or when a pack count was assumed. |
| Running again | Matching the same products again changes no row. Only a pair whose result changed is written. A pair no longer produced is marked superseded, never deleted. |
| Your decisions stay | A run never changes a pair a person approved or rejected. If a product of such a pair later changes brand, size, chemistry, pack count or line, the pair is flagged "look again" and returns to the review queue with what changed. |
| Stale pages | A decision is refused if the pair or either product changed after the page was loaded. |

The Matches page has three lists: **To review** (pairs waiting for a person), **Settled without a person** (accepted as the same item or another pack size, or settled either way by the adjudicator: approve or reject each one once to measure how often that is right), and **All matches**. Each pair shows both products side by side, the rule, and the evidence. A product's page lists its matches.

After changing a rule in `src/core/match/`, bump `MATCH_ALGORITHM_VERSION` in `types.ts` and run `npm run pipeline:rematch -- <run number>`.

### The adjudicator

A pair the rules cannot settle (R5) can be put to a Claude model. **It is not connected yet:** the Claude API client is not installed, so these pairs wait in the review queue with "no adjudicator was available". Everything around the call is built and tested against a stand-in client:

| Rule | What happens |
|---|---|
| Never asks twice | Every answer is stored. The same question (same model, same instructions, same product text) is answered from the stored one, with no call and at no cost, also when no key is set. |
| Budget | A run spends at most `LLM_RUN_CAP_USD` (default $5) and makes at most 200 calls. Before each call the room left must cover that call's worst case. A call that failed outright is counted at its worst case, and after five such failures no more are made in the run. |
| Time | No call is started once the job has adjudicated for 15 minutes. |
| Checked | An answer settles a pair only at confidence 0.90 or more, and only when the size and pack count the model read for both products agree with the normalizer's. An answer that leaves one out, or disagrees, goes to a person. So does an answer of "comparable" for two products that carry one brand, because a comparable is a product of another brand; that pair is stored as not settled, so the person has to name its type. A pair that was already flagged always goes to a person. |
| Two lines of one brand | The model is told to compare model numbers when the titles name no product line, and to answer "not a match" for two lines of one brand, as the rules do. To it, as on the pages, a comparable is a product of another brand. |
| Untrusted text | Product titles and specifications are sent as data in one delimited section and are bounded in size. The model is told not to act on anything written in them. |
| No answer | A refusal, a cut-off answer or one that cannot be read is stored and goes to a person. A failed call, or a run out of budget or time, ends the step "Done, with gaps"; `npm run pipeline:rematch` tries those pairs again. |

### The golden set

To measure the matching, a sample of our products is labelled by hand on **Matches → Golden set**. "Draw the sample" picks 40 in-scope products at random, spread over the battery sizes, and holds every other one back as a check. For each one the page lists every competitor product of the same brand or size, or with the same barcode or model number; what the matching proposed is deliberately not shown. Mark each as the same item, the same product in another pack size, neither, or a near miss.

Every product is shown with its model number. Compare the model numbers and the prices as well as the titles: a brand can sell two lines in one size under titles that read alike. Home Depot lists Energizer's standard lithium coin cells (model `2032BP-…`) and its dearer Ultimate line (`2032VBP-…`) that way.

An answer is stored for every product on the page, so the set is exactly what a person looked at. A competitor product that turns up later is marked "New since you labelled" and stays out of the set until that product of ours is saved again. A form loaded before the list changed is refused.

- `npm run golden:evaluate` prints precision and recall for "same item" and "another pack size", for the rules alone and with the adjudicator's stored answers, and names every pair accepted as the same item against its label. It also prints how often a person agreed with pairs accepted without one (the "Settled without a person" list). It makes no call. The held-back half is left out unless `-- --holdout` is added: look at it once, after tuning is finished.
- `npm run golden:export` writes the labelled set to `tests/golden/batteries.json`, which `npm run golden:evaluate -- tests/golden/batteries.json` scores without a database.

Labels made on made-up Lowe's rows show how the rules behave. They say nothing about how real Lowe's products match, and the commands say so in their output.

## Comparing prices and recommending changes

The last three steps of a run give our products a cost, compare each with its match, and work out a price under each strategy. They call nothing.

### Costs are simulated

No real cost or sales volume is on hand, so both are made up. Each of our products gets a unit cost and a weekly volume drawn from its item number and `SIMULATION_SEED`, so the same seed always gives the same numbers. The margin drawn depends on the product's tier and is applied to the first price the product ever had.

The numbers are kept in `data/simulated/costs.batteries.csv`, one line a product, and every run reads that file. To try another cost, change `unit_cost` or `weekly_units` on a line and compare the run again. A line that cannot be read stops the cost step and names the line. So does a file that is not saved as UTF-8: in Excel, choose "CSV UTF-8 (Comma delimited)" when saving. A deleted line is put back as it was. Every page and file that shows a cost, a margin or a weekly figure says it is simulated.

### Compare

| Rule | What happens |
|---|---|
| Which price | The newest price each side had when the run ended. A price that is hidden, read at another store, older than 10 days, or read more than 72 hours from the other side's price is not compared, and the row says why. |
| Which match | Accepted matches only. The same item comes before another pack size, then a product in stock before one whose stock is unknown or out, then the nearest pack size. |
| Other pack sizes | The competitor's price is scaled to our pack size. Larger packs cost less a cell, so such a row is marked, and every figure is shown beside the same figure for same-item rows alone. A pack more than twice or less than half ours is shown and not counted. Under the seeded strategies a row of this kind moves no price (see Recommend). |
| Comparable products | Another brand's product is shown for reference. It is never counted and never moves a price. |
| Promotions | The competitor's promotion price is the one compared, and the row is marked. |
| A price out of line | A competitor price more than 50% away, cell for cell, from every nearby pack size of the same product is marked. When two or more nearby pack sizes stand against it, it does not move our price. |
| Parity | A gap under 1% of the competitor's price. |
| Figures | Coverage, how often we are cheaper, and the price index (our prices as a share of theirs), plain and weighted by simulated weekly units. |

### Recommend

Each active strategy gives every one of our products a row: a cut, a rise or a hold, with the reason.

| Rule | What happens |
|---|---|
| Target | Match: the competitor's price for our pack size. Beat by 5%: 5% under it. |
| Which matches | Only a match with the same item moves a price. This is the strategy setting `eligible_match_types`, narrowed on 27 November 2026. |
| Margin floor | No recommended price leaves less than 15% margin on the simulated cost. A price already below the floor is raised to it, whatever the competitor charges. |
| Largest change | A price moves at most 15% in one run. The margin floor outranks this limit. |
| Endings | A price ends in .97 or .99 when one lies so near the price aimed at that the next run would leave it there: under 5 cents or 1% of the price, whichever is larger. Otherwise the price keeps the cents the rules gave it, and the row says so. |
| Too small | A change under 5 cents or 1%, whichever is larger, is a hold. |
| Holds | No accepted match, a match that is another pack size or only comparable, a match the rules are less than 0.85 sure of that no person approved, a pack too far from ours, a competitor out of stock, a competitor price out of line, or a competitor price in doubt. The row says which. |
| A price in doubt | A competitor price that stands apart from the one other pack size near it, on a listing that does not show its stock. This is the strategy setting `hold_price_in_doubt`, added on 27 November 2026. |
| Marked, not held | A competitor promotion, competitor stock not known, a competitor price that stands apart from one other pack size, and a promotion of our own. Under a strategy that acts on another pack size, such a match is marked too. |
| Rises | Allowed, and listed on their own tab. |

### The pages

**Compare** shows the figures, then one row a product: both prices, the competitor's price for our pack size, the gap, and why a row is not counted. **Recommendations** shows one strategy at a time. Opening a row shows what it was worked out from: both price readings and where each came from, the match, the strategy's settings, each constraint that changed the number, and the cost. A link under the tabs downloads every row of the strategy as a CSV file; each simulated column says so in its name, and each line says what its prices rest on.

How the dashboard behaves (2 December 2026):

| Where | What |
|---|---|
| Every page | The links to the pages are grouped by what they are for. On a narrow screen they sit behind a menu button. A skip link leads past them. |
| Pipeline | "Start run" asks for a confirmation that says what a run spends from the data API, since a real run spends paid calls. Cancelling a run is still one click. Under the run, "Latest results" shows the newest compared run's price index, win rate, price changes and pairs to review, each linking to its page. |
| Products and Recommendations | An opened product or recommendation no longer pushes the list down. On a wide screen (1280 pixels and up) it sits in a column beside the list, which stays usable, so the next row opens in the same panel. On a narrower screen it slides over the list as a sheet, and a click beside it closes it. Escape or Close shuts it and puts the focus back on the row. |
| Products | A search box finds a product by its title, item number, model or brand. Every word of the search must be found, each in any of those fields, so "duracell aa" works although Home Depot titles leave the brand out. |
| Lists and tables | Tabs show their counts, a link shows a small spinner while its page loads, and long tables keep their headings in view. |
| Simulated figures | Every figure that rests on made-up data carries a violet "Simulated" mark, kept apart from the orange of a warning. |

Reworked on 3 December 2026 after reference screens of a price-intelligence product the owner chose:

| Where | What |
|---|---|
| Every page | A blue palette, navy table headings in small capitals, and the current page marked in amber. Filter labels are small capitals. |
| Compare | Under the figures: **Price per cell, by size**, a matrix of each size's average price per cell, ours beside the competitor's, the higher of each pair in deep blue and the lower in pale blue; **Average price per cell**, the same as bars, ours in blue and theirs in grey; **Where our prices sit**, how many products sit at each distance from the competitor's price, in 5% steps; and **Price spread**, one product beside every product of the competitor it was matched with, each priced for our pack size, with their average marked. A size in the matrix, or the **Size** pills above the table, narrows the table to that size. In the table, the higher of our price and theirs for our pack is shaded the same way. |
| Recommendations | Our current price is tinted by what the strategy does to it (green for a rise, blue for a cut, grey for a hold), and the recommended price carries a green arrow up, a red arrow down or a yellow bar. |
| Products | An opened product shows its price over its recent readings as a line, above the table of readings. A reading from Fleet Farm's own page says "Product page". |
| Pipeline | "How a run works" and the start confirmation name where each retailer's prices come from, and the Home Depot store. |

Restyled on 4 December 2026, when the owner asked for a white page, squarer corners and a look less like a generated template, closer to the same reference screens:

| Where | What |
|---|---|
| Every page | Always light, on a white page: the dark theme is gone. Panels and tables are white with a hairline edge, square corners and no shadow; controls and tags have 2px corners. The links sit in a navy bar along the top, the current page underlined in amber, Settings at the far end. Titles are large and in regular weight. The type is Public Sans, a Franklin Gothic like the reference screens', whose figures are all one width, so prices line up in a column. |
| Figures | The figures of Pipeline and Compare sit in one ruled strip, each with its name in small capitals over the number, rather than in separate cards. The price index is a blue mark on a grey scale with parity ticked. |
| States | A run's or a job's state is a small square of its colour and the word, rather than a pill. Notes are set off by a coloured rule down the left, without icons. |
| Pipeline | The five steps are the columns of one strip, each numbered, with its state, a thin progress bar and its jobs. |
| Recommendations | Each strategy shows its cuts, raises and holds as a ruled row, with the red arrow down, green arrow up and yellow bar the table uses. |
| Categories | A category is switched on and off with a square tick box (still a switch to a screen reader). |
| Compare | The page no longer scrolls on past its end: text kept for screen readers in the long table was placed against the page rather than the table, which made the page some 3,500 pixels taller than its content. |

### Comparing a run again

`npm run pipeline:recompare -- <run number>` works an ended run out again without collecting anything. Use it after reviewing matches, editing the cost file, or changing a strategy. It uses the prices the run had, judged at the moment the run ended, with the matches and strategies as they are now, and it replaces the run's comparisons, recommendations and figures. It is refused once a person has decided one of the run's recommendations. If its cost step fails, the compare and recommend steps do nothing and what is on file stays.

### Changing a strategy

The two strategies and their settings are in `src/config/seed-data.ts`. There is no editing screen. After a change:

1. `npm run setup` stores a new version of each changed strategy and retires the old one.
2. `npm run pipeline:recompare -- <run number>` works the run out under the new versions.

Recommendations already on file keep the version they were worked out under, so an older run still explains itself. The Settings page shows what each active strategy acts on, and each recommendation shows the settings of its own version.

| To | Set in `SHARED_STRATEGY_PARAMS` |
|---|---|
| Let a match with another pack size move a price again | `eligible_match_types: ['exact', 'equivalent']` |
| Let a competitor price in doubt move ours again, with a note | `hold_price_in_doubt: false` |

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Starts the dashboard and the worker together. Ctrl-C stops both. A worker that ends with an error is started again, up to five times. |
| `npm run dev:web` | The dashboard alone. |
| `npm run worker` | The worker alone. Only one works at a time; a second one stands by and takes over if the first stops. |
| `npm run pipeline:run -- batteries` | Starts one run for a category, works it to the end, and exits. For a scheduler. |
| `npm run pipeline:reparse -- 2` | Parses an ended run's saved responses again and exits. Makes no call. The run keeps its status; the parse job is added to its page. |
| `npm run pipeline:renormalize -- 3` | Normalizes every product again and exits. Makes no call, and writes only the products whose result changed. The jobs are added to the page of the ended run that is named; any ended run will do. An open run page shows added jobs by itself, within about 10 seconds. |
| `npm run pipeline:rematch -- 3` | Matches every product again and exits. Writes only the pairs whose result changed, and never a pair a person decided. The job is added to the page of the ended run that is named. |
| `npm run pipeline:recompare -- 3` | Works out an ended run's costs, comparisons and recommendations again and exits. Makes no call. The jobs are added to the page of the run that is named. |
| `npm run golden:evaluate` | Scores the matching against the hand-labelled golden set. Makes no call and writes nothing. |
| `npm run golden:export` | Writes the labelled golden set to `tests/golden/batteries.json`. |
| `npm run setup` | Applies migrations, then loads the reference data. Safe to repeat. |
| `npm run db:migrate` | Applies the SQL migrations in `drizzle/`. |
| `npm run db:seed` | Loads retailers, categories, entry points and strategies. Running it twice changes nothing. |
| `npm run db:generate` | Generates a new migration after a schema change in `src/db/schema/`. |
| `npm run check` | Lint, type check, and unit and integration tests with coverage. |
| `npm run test:e2e` | Browser tests of the dashboard and the worker against a throwaway database. Uses the installed Chrome. Collection answers from saved responses in `tests/fixtures/replay/`; no test can reach the live API. |

## Where data comes from

| Retailer | Source |
|---|---|
| Fleet Farm (ours, by default) | Its own product pages at www.fleetfarm.com, read as "Collecting Fleet Farm prices" above says. The site's online price; no store. Needs nothing in `.env.local`. |
| The Home Depot | The SerpApi data API, pinned to the store in our retailer's market: 4928 (East Appleton, WI 54915) with Fleet Farm, 6891 (Bronx Terminal) with Lowe's. `HOMEDEPOT_STORE_ID` and `HOMEDEPOT_STORE_ZIP` pin another. Needs `SERPAPI_KEY` in `.env.local`. |
| Lowe's (ours with `SELF_RETAILER=lowes`) | A price sheet entered by hand, using `data/lowes-batteries-template.csv`, saved into `data/import/lowes/`. Needs `LOWES_STORE_NUMBER` in `.env.local`. |
| Costs and weekly units | Simulated. Drawn from `SIMULATION_SEED` and kept in `data/simulated/costs.batteries.csv`, which is not committed. No real cost is on file. |

A database holds one retailer as ours and one Home Depot store: `npm run setup` refuses to add a second retailer as ours to a database that holds the first one's products, and refuses to pin another Home Depot store over prices on file for the first. Start a new database (`DATABASE_PATH`) to switch either.

No code in this repository reads lowes.com or homedepot.com. The only site our own code reads is www.fleetfarm.com, and only the addresses its `robots.txt` allows. `data/simulated/` holds made-up Lowe's rows for development; see its README.

## Layout

| Path | Contents |
|---|---|
| `src/core/` | Pure logic: money in integer cents, barcodes, text, the product normalizer and its dictionaries, the matching rules and golden-set scoring (`match/`), the comparison and its figures (`compare/`), simulated costs and the cost file (`costs/`), the pricing engine and strategy settings (`pricing/`), CSV reading and writing, the run plan and stepper status. Imports nothing else from the app. |
| `src/llm/` | The adjudicator: stored answers, budget and time limits, and the interface a Claude API client will implement. No client is installed yet. |
| `src/config/` | Environment schema, tunable defaults, reference data. |
| `src/db/` | Schema, migrations check, connection, repositories, page queries, seed, the job queue and the run state machine (`run-control.ts`). |
| `src/acquire/` | Where raw responses come from: the SerpApi client, the polite reader of a retailer's own pages (`direct-source.ts`), replay sources that answer from saved responses and pages, the import folder reader, and the archive under `data/raw/`. |
| `src/extract/` | Pure parsers: response, page or sheet text in, typed products and prices out (`homedepot/`, `fleetfarm/`, `lowes/`), and the bot-check test. No network, no database. |
| `src/pipeline/` | The worker: job runner and stages (`stages/`): collecting and parsing Home Depot, importing Lowe's sheets, normalizing and matching products, simulating costs, comparing and recommending. |
| `src/app/` | The Next.js dashboard. Never imports `src/pipeline/`: it queues work by writing rows. |
| `scripts/` | Command-line entry points: migrate, seed, worker, one-shot run, parsing, normalizing, matching or comparing again, the golden-set commands, and the combined dev command. |
| `drizzle/` | Generated SQL migrations. Committed. |
| `data/` | Database, raw responses, logs, imports. Not committed, except the template and `data/simulated/`. |
| `spike/` | Throwaway code and saved API responses from the feasibility spike. |
