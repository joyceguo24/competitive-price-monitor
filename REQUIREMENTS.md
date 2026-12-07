# Pricing Intelligence Agent — Requirements & Discovery Doc

> **Status:** Revision 2.4 — Fleet Farm replaced Lowe's as "us" on 2026-12-03 (decision #21), read from its own product pages, against Home Depot store 4928 in East Appleton, Wisconsin; the first run with real prices on both sides ended on 2026-12-04. Every build step, P0.0 to P0.8, is built. Phase 0 is not closed: exit criterion 3 still needs a person's audit of the matches. Revision 2.3 narrowed decision #15 and added one hold; both changes are Claude's, kept on 2026-11-28 when Joyce left the choice to Claude (Section 11, #15).
> **Last Updated:** 2026-12-04
> **Owner:** Joyce
> **Design doc:** [Engineering Design & Implementation Plan](https://claude.ai/artifact/LMqwjFQXjCJN9dPv18pmF4)

**How to read this file**

- This file says *what* we are building and *why*. The design doc says *how* (architecture, data model, algorithms, build order). If the two disagree on a Phase 0 detail, the design doc wins and this file gets corrected.
- Section 11 is the list of decisions. Section 10 is the build order. Read those two first.
- Sections 2–9 also hold discovery notes for later phases. A question still unchecked there is a Phase 1+ question and does not block Phase 0.
- Revision 1 (2026-11-22) is kept unchanged at `docs/archive/REQUIREMENTS-v1-2026-11-22.md`. What changed and why is in [Revision history](#revision-history).

---

## 1. Vision & Objectives

**One-liner:** An agent that monitors competitor pricing across home improvement retailers, matches SKUs (exact or similar), and recommends pricing adjustments for Lowe's.

### Key Questions — ANSWERED

- [x] **What is the primary business goal?** Research tool — explore competitive pricing dynamics and recommendation strategies
- [x] **Who is the end user?** Researcher / analyst (Joyce)
- [x] **What does "success" look like in 6 months?** Cover 8+ categories, full competitor map, weekly-updated pricing recommendations. This is a target, not a commitment: it is re-assessed once the Phase 0 spike shows whether the two easiest retailers can be collected at all
- [x] **Is this an internal tool, a SaaS product, or a consulting deliverable?** Research project
- [x] **What pricing authority does the user have?** N/A — recommendations only, no real price changes
- [x] **Cost/margin data?** Simulated. Once real SKUs are scraped, generate a CSV with simulated cost, margin, and volume data
- [x] **Budget?** $0 for data — no paid proxy services or paid data providers. After the spike, data comes from SerpApi's free plan and a hand-entered sheet, with no scraper of our own (#19, #20). The only permitted spend is optional Claude API calls for matching, hard-capped at $5 per pipeline run (Section 11, #13). The pipeline must complete with no API key
- [x] **Update frequency?** Weekly. In Phase 0 a run is started by hand from the dashboard; nothing may assume runs are exactly 7 days apart

---

## 2. Competitive Landscape — Who Are We Tracking?

### Primary Competitors (Direct — Home Improvement)

| Retailer | Website | Priority | Notes |
|----------|---------|----------|-------|
| Home Depot | homedepot.com | P0 | Lowe's #1 competitor, largest overlap |
| Menards | menards.com | P1 | Regional (Midwest), aggressive pricing |
| Ace Hardware | acehardware.com | P1 | Franchise model, premium pricing |
| True Value | truevalue.com | P2 | Cooperative model |
| Harbor Freight | harborfreight.com | P2 | Tools & hardware, deep discount |

### Secondary Competitors (General Retail with Overlap)

| Retailer | Website | Priority | Notes |
|----------|---------|----------|-------|
| Amazon | amazon.com | P1 | Price anchor for consumers, huge catalog |
| Walmart | walmart.com | P1 | Overlaps on commodity SKUs (batteries, bags, cleaning) |
| Costco | costco.com | P2 | Bulk packs, limited SKU overlap |
| Target | target.com | P3 | Minor overlap (home goods, seasonal) |
| Tractor Supply | tractorsupply.com | P3 | Outdoor/rural overlap |
| Build.com / Ferguson | build.com | P2 | Plumbing, fixtures, pro-grade |

### Key Questions

- [ ] **Which competitors matter most per category?** (e.g., Amazon for batteries, Home Depot for ceiling fans, Menards for lumber)
- [x] **Do we track marketplace sellers** (Amazon 3P, Walmart Marketplace) or only 1P/retailer-sold? 1P only. Record the seller where the page shows it; exclude non-1P offers from comparison
- [x] **Regional pricing?** Yes. Home Depot and Lowe's both price per store, so there is no "national default". Pin one Lowe's store and one Home Depot store in the same metro; every price observation records the store it was read for. **Stores: to be chosen by Joyce**
- [x] **Do we track in-store-only pricing** or just online? Online price for the pinned store only

---

## 3. Category Taxonomy & Prioritization

### Proposed Category Hierarchy

```
Level 1: Department        (e.g., Electrical, Plumbing, Outdoor)
Level 2: Category          (e.g., Batteries, Wire & Cable, Outlets)
Level 3: Subcategory       (e.g., AA Batteries, 9V Batteries, Rechargeable)
Level 4: SKU               (e.g., Duracell AA 24-pack)
```

### Starter Categories (User-Selected Priority Queue)

| # | Category | Why First | Est. SKU Count | Match Difficulty |
|---|----------|-----------|----------------|------------------|
| 1 | Batteries | Commodity, easy to match, high volume | ~200-500 | Low |
| 2 | Trash Bags | Commodity, brand-driven, pack-size matching | ~150-300 | Low |
| 3 | Light Bulbs | Commodity, specs matter (lumens, wattage, type) | ~500-1000 | Medium |
| 4 | Toilets | Brand + model number matching, feature-rich | ~200-400 | Medium |
| 5 | Ceiling Fans | Many attributes (size, style, light kit, motor) | ~300-600 | High |
| 6 | Power Tools | Brand loyalty, model numbers, kit vs bare tool | ~500-1000 | Medium |
| 7 | Paint | Brand-exclusive (Behr=HD, Valspar=Lowes), hard to compare | ~1000+ | Very High |
| 8 | Lumber | Commodity, regional pricing, dimensional | ~100-300 | Low (but regional) |

The SKU counts and match difficulty above are estimates made before any page was read. For Batteries, expect fewer exact brand + model overlaps than "easy to match" suggests: manufacturers ship retailer-exclusive pack sizes and model numbers, and neither retailer is known to show a UPC on the page.

### Phase 0 Scope — What "Batteries" Means

- **In scope:** single-size consumer cells — AA, AAA, C, D, 9V, coin/button, and specialty sizes (CR123A, 23A, N, AAAA), including rechargeable NiMH.
- **Out of scope** (stored when scraped, never matched or priced): power-tool battery packs, automotive batteries, chargers, device-specific batteries, mixed-size assortments.
- Scope is decided by product type only. A product whose attributes fail to parse is still in scope and counts as a normalization failure.

### Key Questions

- [x] **Who controls the priority queue?** The database, edited from the dashboard's category page
- [x] **How do we define "category"?** Our own canonical tree. Each category maps to each retailer's listing URLs. Subcategory (AA, 9V, …) is assigned from normalized attributes, not from retailer breadcrumbs
- [x] **How many SKUs per category do we realistically need to cover?** Phase 0: every in-scope product listed for the pinned store
- [x] **Should we start with a single category end-to-end (vertical slice) or build horizontal infrastructure first?** Vertical slice: Batteries, Lowe's vs Home Depot, end to end
- [ ] **Are there categories that are "off limits"?** (e.g., private label, services, installed products)

---

## 4. Data Acquisition — Scraping & Collection

### 4.1 Lowe's Catalog (Our SKU List)

**Source options:**
- Scrape lowes.com category pages to get product listings
- Lowe's product API (if one exists publicly)
- Product data feed / sitemap.xml parsing
- Manual CSV upload (for initial prototype)

**Decided 2026-11-23: Lowe's data is entered by hand. No tool reads lowes.com.** Lowe's Terms prohibit any robot or automated process for retrieving or data-mining the site, and the site returns "Access Denied" to a tool-driven browser (see `docs/spike/P0.0-findings.md`). So:

- Joyce browses Lowe's as a shopper and records a **sample of 60–100 in-scope batteries** in a spreadsheet (CSV): product link, item number, title, brand, model number, price, sale price if shown, in stock or not, date, store.
- **Sampling rule, fixed before the first entry** so the sample is not cherry-picked: for each size (AA, AAA, C, D, 9V, coin), take the products in the order the default listing shows them until the per-size quota is filled.
- **Weekly refresh:** she re-reads the same products and adds a new dated price for each (about 20–30 minutes).
- The pipeline's file-import path loads the CSV. Size, chemistry and pack count are still derived from the title by the normalizer, so hand entry stays small.
- **All KPIs describe this sample, not Lowe's whole battery catalog,** and the dashboard says so.
- **Simulated stand-in for development (added 2026-11-24):** `data/simulated/lowes-batteries-simulated.csv` holds made-up rows for 77 products in the same columns (three dates by 2026-11-27), so the import path can be built before the real sample exists. Its prices are invented and nothing in it was read from lowes.com. Every item number starts with `SIM-`; the importer marks such rows as simulated, the dashboard labels any result that includes them, and the file never goes in `data/import/lowes/`. Details in `data/simulated/README.md`.

**Data to collect per SKU:**
- SKU / Item number
- UPC / EAN (if visible)
- Product title
- Brand
- Model number
- Price (regular, sale, clearance)
- Category / breadcrumb
- Product URL
- Key attributes (varies by category)
- Image URL
- Ratings / review count
- In-stock status

### 4.2 Competitor Product Scraping

**For each competitor, we need to:**
1. Discover their product catalog for a given category
2. Navigate to product detail pages (PDPs)
3. Extract structured attribute data
4. Extract pricing (regular, sale, promo, member pricing)

**Scraping challenges by retailer:**

| Retailer | Anti-Bot | Dynamic Content | Notes |
|----------|----------|-----------------|-------|
| Lowe's (our own catalog) | Aggressive (Akamai) — 403 to non-browser clients, verified 2026-11-23 | Unknown until spike | Highest risk: everything depends on it |
| Home Depot | Refuses a script-driven Chrome (tested 2026-11-23) | Heavy JS rendering | Not scraped by us. Data comes from SerpApi (#20): store-level price, model number, UPC, pack quantity, specifications |
| Amazon | Aggressive | Heavy JS | CAPTCHAs, IP blocking, consider API |
| Walmart | Moderate | API-backed frontend | Could potentially use their API |
| Menards | Low | Simpler pages | Easier target |
| Ace Hardware | Low | Moderate JS | Franchise pricing varies |

### 4.3 Alternative Data Sources (vs. Raw Scraping)

| Approach | Pros | Cons |
|----------|------|------|
| **Raw scraping** (Playwright/Puppeteer) | Full control, free | Fragile, anti-bot, maintenance |
| **Scraping APIs** (ScraperAPI, Bright Data, Oxylabs) | Handles proxies/CAPTCHAs | Cost per request |
| **Product data APIs** (Dataweave, Profitero, Prisync) | Clean data, pre-matched | Expensive, less control |
| **Price tracking services** (Keepa for Amazon, CamelCamelCamel) | Historical data | Limited retailers |
| **Google Shopping API** | Cross-retailer, structured | May not have all SKUs |
| **Affiliate feeds** | Structured product data | Not all retailers offer them |

### 4.4 Acquisition Rules (Phase 0)

These replace the earlier "Playwright stealth first" idea. They were revised on 2026-11-24 after the spike (`docs/spike/P0.0-findings.md`); design doc §5 is being brought in line.

**Where each retailer's data comes from**

| Retailer | Source | Manual work |
|---|---|---|
| Home Depot | SerpApi data API (#20), pinned to store 6891 | None |
| Lowe's | Hand-entered CSV sample (#19) | About 20–30 minutes a week |

**Rules**

1. **We run no scraper of our own against either site, and we do not evade.** No stealth plugins, no user-agent rotation, no proxies, no CAPTCHA solving, no login. Our own script-driven browser was refused by Home Depot once and is not used.
2. **No tool reads lowes.com.** Its Terms prohibit it.
3. **Two sources, one pipeline behind them.** *API* (Home Depot) and *import* (Lowe's CSV). Everything after acquisition is identical for both, and the source is swappable per retailer.
4. **API call budget:** the free plan allows 250 calls a month. The pipeline counts calls, refuses to start a run that would exceed the remaining budget, and never repeats a call whose response is already archived for that run.
5. **A refresh needs listing calls only:** about 20, for one "batteries" search (20, 20 and 19 pages on 24, 25 and 27 November 2026; the estimate before the build was 13). Product-detail calls (UPC, pack quantity, specifications) are made once per product, and again only for a new product or a changed title. They are held to 25 a run, so a run costs about 45 calls until every compared product has had its call.
6. **Every API response and every imported file is archived** as a raw snapshot, so parsers can be fixed and re-run without calling again.
7. **Store pinning:** every Home Depot response is checked for store 6891 before its prices are accepted. A response naming another store is rejected (an unpinned call silently returns a store in Maine).
8. **The API key is read from an environment variable,** never written in code or committed.

### Key Questions — ANSWERED

- [x] **Build vs. buy for data collection?** Neither site can be scraped by us under our own rules. Home Depot comes from a data API on its free plan; Lowe's is hand-entered (Section 4.4)
- [x] **Budget for data acquisition?** $0 — SerpApi's free plan. A one-off $25 month is the fallback if the first month's product-detail calls are not spread out
- [x] **How often do we need to scrape?** Weekly
- [x] **How do we handle rate limiting and IP rotation?** No IP rotation. Calls are counted against the monthly budget (Section 4.4)
- [x] **What about anti-bot detection?** We do not try to defeat it. Home Depot refused our script-driven browser and we stopped (Section 4.4)
- [x] **Do we need historical pricing data?** Yes — price observations are append-only, one set per run
- [x] **How do we handle out-of-stock items?** Flag as OOS, still store the price if displayed. A competitor product that is out of stock produces a "hold", not a recommendation
- [x] **Regional pricing:** One pinned store per retailer in the same metro (Section 2). There is no national default price

---

## 5. SKU Matching Engine — The Core Intelligence

This is the hardest and most valuable part of the system.

### 5.1 Match Types and Confidence

A match records two separate things. **Match type** says what the relationship between the two products is. **Confidence** (0–1) says how sure we are that the type is right. Revision 1 tied a confidence range to each tier; that is dropped, because a cross-brand comparison can be identified with near-certainty and an "exact" claim can be shaky.

```
EXACT
  - Same UPC/EAN barcode, or same brand + identical model number
  - Example: "Duracell CopperTop AA 24-pack (MN1500B24)" at Lowe's = same at Home Depot

EQUIVALENT
  - Same brand, same product line, same size and chemistry — any pack count
  - Compared per unit
  - Example: Duracell CopperTop AA 24-pack vs Duracell CopperTop AA 20-pack

COMPARABLE
  - Different brand, same size, chemistry and rechargeable/non-rechargeable
  - Example: Duracell AA 24-pack vs Energizer AA 24-pack
  - Phase 0: shown in the dashboard, never used to recommend a price

UNDETERMINED
  - The rules (and the LLM, if enabled) could not decide; goes to human review
```

Two former tiers are not matches and are not stored as product pairs:

- **Category benchmark** (old Tier 4) is an aggregate computed in the Compare stage for products with no match. It is not built in Phase 0: a product with no match is listed as such.
- **No match** (old Tier 5) is simply the absence of an accepted match.

Each match also has a review status (auto-accepted, awaiting review, approved, rejected). A human decision is permanent: re-running the matcher never overturns it or resurrects a rejected pair.

### 5.2 Category-Specific Matching Attributes

| Category | Key Matching Attributes |
|----------|------------------------|
| **Batteries** | Size (AA/AAA/C/D/9V/coin/specialty), Chemistry (alkaline/lithium/NiMH/…), Rechargeable Y/N, Pack count, Brand, Product line (e.g. CopperTop vs Optimum), Capacity in mAh (rechargeables) |
| **Trash Bags** | Gallon size, Count, Thickness (mil), Drawstring Y/N, Scented Y/N, Brand |
| **Light Bulbs** | Bulb type (LED/CFL/incandescent), Wattage equiv, Lumens, Color temp (K), Base type, Pack count |
| **Toilets** | Flush type (single/dual), GPF, Bowl shape (round/elongated), Height (standard/comfort), Rough-in, Brand, 1-piece vs 2-piece |
| **Ceiling Fans** | Blade span (inches), Light kit Y/N, Indoor/outdoor, Motor type (AC/DC), Remote Y/N, Smart features, Style |
| **Power Tools** | Voltage, Battery platform, Tool type, Brushless Y/N, Kit vs bare, Brand |
| **Paint** | Type (interior/exterior), Finish (flat/eggshell/satin/semi-gloss/gloss), Size (gallon/quart), Base, Brand |
| **Lumber** | Dimensions, Length, Species, Treatment (pressure-treated/untreated), Grade |

### 5.3 Matching Algorithm Approaches

| Approach | Description | When to Use | Phase 0 (Batteries) |
|----------|-------------|-------------|---------------------|
| **UPC Lookup** | Direct barcode match | Best case, highest confidence | Used when a UPC is present. Matching must still work with zero UPCs |
| **Exact Model Number Match** | Same brand + identical normalized model number | Same-brand products | Used |
| **Model Number Fuzzy Match** | Edit distance on manufacturer model numbers | — | **Not used.** Battery model numbers encode the size in a character or two: Duracell `MN1500B24` is AA and `MN2400B24` is AAA, two characters apart. Fuzzy matching would pair different products |
| **Normalized Attribute Rules** | Compare size, chemistry, rechargeable, brand, product line, pack count after normalization | Same-brand pack variants, cross-brand comparables | Used. Expected to produce most of the coverage |
| **Attribute Vector Similarity** | Encode attributes as vectors, cosine similarity | Cross-brand matching in attribute-rich categories | Not used; deterministic rules are enough for batteries |
| **LLM-Assisted Matching** | Feed product titles + attributes to an LLM, ask "are these the same?" | Ambiguous cases, validation | Optional. Only for same-brand pairs where the rules cannot tell whether the product line is the same |
| **Image Similarity** | Compare product images using embeddings | Visual products (fans, fixtures) | Not used |
| **Title Similarity (TF-IDF / Embeddings)** | NLP on product titles | Quick first-pass filtering | Not used |

Attributes are normalized in an explicit stage before matching (design doc §6). Raw scraped specs never go straight to the matcher.

### Key Questions

- [x] **What confidence threshold triggers a recommendation?** A recommendation needs an accepted `exact` match with confidence ≥ 0.85. Until 2026-11-27 an `equivalent` match with a pack-count ratio between 0.5× and 2× also counted; it is now compared and shown, and moves no price (#15, changed by Claude). `comparable` matches are display-only
- [x] **Who validates matches?** Human-in-the-loop. High-confidence rule matches are auto-accepted; everything else waits in the review page. In the first run, every auto-accepted match is audited by hand once
- [x] **How do we handle multi-packs vs singles?** Normalize to per-unit price. If one Lowe's product matches several competitor pack sizes, one primary match is chosen by a fixed rule (design doc §9.2)
- [ ] **How do we handle bundles/kits?** (e.g., tool + battery + charger kit) — not a batteries question; mixed-size assortments are out of scope in Phase 0
- [ ] **Private label mapping?** Lowe's has Kobalt, Allen+Roth, Harbor Breeze, Project Source. Home Depot has Husky, Hampton Bay, HDX, Glacier Bay. Are these comparable? — Phase 0 treats any cross-brand pair as `comparable` (display-only)
- [x] **How much LLM usage is acceptable for matching?** At most $5 per pipeline run, enforced in code. Estimated first full run: about $3 on the default model, about $0.10 on the cheaper one
- [x] **Do we need a "matching training set"?** Yes — a golden set labelled by Joyce *independently of the engine's output* (about 40 sampled Lowe's products plus 30 hard negatives), used to measure precision and recall
- [ ] **How do we handle product variants?** (colors, sizes within same product family) — not a batteries question

---

## 6. Pricing Strategy Engine

### 6.1 Strategy Types

| Strategy | Description | Example |
|----------|-------------|---------|
| **Match** | Set price equal to competitor | HD has Duracell AA 24pk at $18.99, we match at $18.99 |
| **Beat by %** | Undercut by a fixed percentage | HD at $18.99, we set $18.04 (5% below) |
| **Beat by $** | Undercut by a fixed dollar amount | HD at $18.99, we set $17.99 ($1 below) |
| **Floor Price** | Never go below a minimum margin | Match HD but not below 15% margin |
| **Premium** | Stay above competitor (brand positioning) | We're 5% above on premium items |
| **Promotional Parity** | Match only during competitor sales | Only react to HD sale events |
| **Psychological Pricing** | Round to .97, .99, .00 endings | Calculated $18.04 becomes $17.97 |
| **Category Role-Based** | Different strategy per product role | Traffic drivers = aggressive, profit items = hold |

### 6.2 Product Role Classification

| Role | Description | Pricing Approach |
|------|-------------|------------------|
| **Traffic Driver / KVI** | High-visibility items customers compare | Must be competitive, low margin OK |
| **Profit Generator** | Less price-sensitive, good margins | Hold price, don't react to every move |
| **Commodity** | Undifferentiated, price is #1 factor | Match or beat, volume game |
| **Exclusive / Private Label** | No direct comparison exists | Price based on value, not competition |
| **Long Tail** | Low sales volume, niche | Don't invest effort, hold price |

### 6.3 Pricing Rules & Constraints

- **Minimum margin floor** — margin means **gross margin on price**: (price − cost) ÷ price. The Phase 0 floor is 15%. At a $10.00 cost the lowest allowed price is $11.77 (not $11.50, which would be a 15% markup on cost)
- **MAP (Minimum Advertised Price)** — some brands enforce this. Out of scope until a MAP data source exists
- **Maximum price change per period** (avoid shocking customers with big swings)
- **Price change cooldown** (don't change same SKU more than once per week?)
- **Bundle coherence** (if you drop the drill price, should the kit price also drop?)
- **Promotional calendar awareness** (don't undercut your own upcoming sale)

### 6.4 Phase 0 Engine

- **Strategies:** *match* and *beat by 5%*, each run against the same comparisons so their outcomes can be compared. The other strategies in 6.1 and the product roles in 6.2 are Phase 3.
- **Constraints applied to every recommendation:** margin floor, maximum change per period, price endings.
- **Order of precedence when they conflict:** margin floor > maximum change > price ending > strategy target. A price ending is never allowed to push a price below the floor.
- **Floor correction:** a product already priced below its floor gets a recommendation to raise it, whether or not it has a match.
- **Competitor on promotion:** compare against the promotional price and flag it. **Competitor out of stock:** hold.
- **Which matches move a price** (since 2026-11-27, Claude's change to #15): an accepted same-item (`exact`) match only. A match with another pack size is compared, shown and counted in the comparison figures, and holds.
- **Competitor price in doubt** (since 2026-11-27, Claude's rule): hold when the competitor's price stands apart from the one other pack size near it and the listing does not show its stock. Either doubt alone only flags the recommendation. A price that two or more nearby pack sizes stand against already held.
- **Price increases** are allowed and flagged.
- **Costs are simulated:** generated once per SKU from its first observed price with a fixed seed, so margin moves when price moves. The algorithm and its invariants are in design doc §10–§11.

### Key Questions — PARTIALLY ANSWERED

- [x] **Do we have access to Lowe's cost data / margin data?** No — will use **simulated data** (generate CSV with fake cost/margin/volume once real SKUs are scraped)
- [ ] **What pricing strategies does Lowe's currently use?** Research — will model multiple strategies and compare outcomes
- [x] **How are price changes actually implemented?** N/A — research only, output is recommendations
- [x] **Who approves price changes?** N/A — no real approvals, just analysis
- [ ] **How do we handle MAP violations by competitors?** Cannot be flagged yet: there is no MAP data source. Deferred
- [ ] **Should we factor in shipping costs?** Start with sticker price only, note shipping policy differences
- [ ] **How do we account for loyalty programs / member pricing?** Scrape default public pricing only for now
- [ ] **Do we consider "total value" (warranty, free delivery, installation)?** Sticker price only for MVP

---

## 7. Output & Deliverables — What Does the User See?

### 7.1 Dashboard Views

1. **Category Overview** — All categories, coverage %, avg price position vs competitors
2. **Category Deep Dive** — All SKUs in a category, matched competitors, price gaps
3. **Action Queue** — Prioritized list of recommended price changes
4. **Match Review** — Human-in-the-loop for validating uncertain matches
5. **Competitor Monitor** — Recent price changes detected across competitors
6. **Strategy Config** — Set rules per category, per competitor, per product role
7. **Audit Trail** — History of all recommendations made and actions taken

### 7.2 Key Metrics / KPIs

All KPIs are computed over the **comparison population**: in-scope Lowe's products that have an accepted `exact` or `equivalent` primary match and a fresh price on both sides. "Fresh" means both prices are at most 10 days old and were observed within 72 hours of each other; anything older is excluded and shown as stale, never used for a recommendation.

- **Price Index** — 100 × (sum of our prices) ÷ (sum of the matched competitor prices, converted to our pack size). 100 = parity, below 100 = we are cheaper. Reported unweighted and weighted by simulated weekly units. A ratio of sums, not an average of per-item percentages, so cheap items do not dominate
- **Coverage** — comparison population ÷ all in-scope active Lowe's products. Also reported including `comparable` matches
- **Win Rate** — share of the population where our per-unit price is lower. Parity is reported separately
- **Opportunity Size** — sum over recommendations of (recommended − current price) × simulated weekly units. Assumes volume does not react to price and uses simulated volume; labelled that way in the dashboard
- **Match Distribution** — counts by match type and by review status
- **Price Change Velocity** — how quickly competitors change prices. Needs several weeks of history; Phase 1

### 7.3 Reporting / Export

- [ ] CSV/Excel export of all matches and recommendations
- [ ] Scheduled email reports (weekly category summaries)
- [ ] API for integration with existing pricing systems
- [ ] PDF reports for executive review

### Key Questions

- [x] **What's the MVP output?** Web dashboard, local only. Phase 0 routes are listed in design doc §13
- [ ] **Do users need real-time alerts** when a competitor drops price on a key item?
- [ ] **What level of detail do executives want vs. category managers?**
- [ ] **Integration with existing tools?** (Slack alerts, email, internal pricing systems)

---

## 8. Technical Architecture (High-Level)

### 8.1 Proposed Stack

```
Processes:            Two local processes sharing one SQLite file:
                      - Next.js web app (dashboard, reads, enqueues jobs)
                      - Long-lived Node worker (makes the API calls and imports, runs one job at a time)
Acquisition Layer:    Home Depot: SerpApi data API (free plan), store 6891
                      Lowe's: hand-entered CSV import. No scraper of our own (Section 4.4)
Queue / Scheduler:    A jobs table polled by the worker. Manual trigger in Phase 0 (no cron)
Matching Engine:      TypeScript, deterministic rules (UPC > exact model > normalized attributes)
                      + optional Claude API for same-brand pairs the rules cannot decide
Data Storage:         SQLite (WAL mode) with Drizzle ORM + better-sqlite3
                      Money as integer cents. JSON stored as text and validated on read/write
Simulated Data:       Cost and volume generated once per SKU (seeded), stored in the database,
                      exported as CSV
API Layer:            Next.js route handlers / server actions for queries and for enqueueing jobs.
                      A scrape never runs inside a web request
Frontend:             Next.js (current stable) App Router + Tailwind + shadcn/ui
                      - Step-by-step pipeline view (Categories > Scrape > Match > Compare > Recommend)
                      - Category management with priority queue
                      - SKU match review interface
                      - Pricing recommendation dashboard
Notifications:        None for MVP. Failures surface in the dashboard
```

Use the current stable version of each package at the time of P0.1; version-sensitive points are listed in design doc §3.4.

### 8.2 Data Model

The seven-table sketch from revision 1 is superseded. It had no place for store, seller, availability, per-URL fetch state, match evidence, review state, costs, strategy settings or run grouping.

The Phase 0 model was designed with fifteen tables, defined once in design doc §4:

```
retailers, categories, retailer_categories, products, price_observations,
pipeline_runs, jobs, fetch_tasks, snapshots, matches, llm_calls,
product_costs, strategy_configs, comparisons, price_recommendations
```

The build added five, so the database has twenty: `worker_lease` (one worker at a time, P0.2), `sheet_imports` and `sheet_import_issues` (the Lowe's price sheets and their refused rows, P0.4), and `golden_sources` and `golden_labels` (the hand-labelled matching sample, P0.6).

Do not redefine columns here; change them in the design doc.

### 8.3 Pipeline Flow

The dashboard stepper shows five stages: **Categories > Collect > Match > Compare > Recommend** (the second was called Scrape before the build; nothing is scraped). Behind them the worker runs these jobs in order:

```
1. ACQUIRE           — Lowe's, then Home Depot: discover listings, fetch detail pages, archive snapshots
2. NORMALIZE         — Turn raw specs into size, chemistry, pack count, brand, product line
3. MATCH             — Rules first, optional LLM for undecided same-brand pairs
   (REVIEW)          — Human approves/rejects uncertain matches. Does not block the run:
                       unreviewed matches are simply left out of comparison
4. SIMULATE COSTS    — Create a cost row for any SKU that does not have one yet
5. COMPARE           — Price gaps, positions, KPIs over fresh, accepted matches
6. RECOMMEND         — Once per active strategy
```

There is no "execute" or "push to pricing system" step. The output is recommendations and exports only.

### Key Questions

- [x] **Hosting?** Local only, bound to localhost, no login. Deployment is not planned
- [ ] **How much data are we storing?** Need to estimate DB size — measure after the first full run (page snapshots are the bulk)
- [x] **Do we need a job queue or is cron sufficient for MVP?** A jobs table plus one worker process. Cron on a laptop skips runs while it sleeps, so Phase 0 is triggered by hand
- [x] **LLM costs:** Capped at $5 per run; see Section 5 key questions
- [x] **Caching strategy?** Saved pages are an archive for re-parsing, not a cache that stands in for a scrape. A price is usable for comparison for 10 days

---

## 9. Legal & Ethical Considerations

### Critical Questions

- [ ] **Is scraping these retailer websites legal?** (Check robots.txt, ToS for each)
- [ ] **Do we need to comply with CFAA (Computer Fraud and Abuse Act)?**
- [ ] **Are there data licensing agreements** we could use instead of scraping?
- [ ] **Price-fixing / antitrust concerns?** We're recommending prices based on competitors — need legal review
- [ ] **Rate limiting / politeness:** How do we avoid degrading competitor websites?
- [ ] **Data retention:** How long do we keep scraped data? GDPR/CCPA implications?

### Status of the Checks (2026-11-23)

| Check | Home Depot | Lowe's |
|-------|-----------|--------|
| `robots.txt` | Read. Category (`/b/`) and product (`/p/`) pages are not disallowed; search is | Read in a browser. Listing (`/pl/`) and product (`/pd/`) pages are not disallowed; search, sorted/filtered listings and the product pricing, availability and specs sub-endpoints are |
| Terms of Use | Read in a browser. Personal, non-commercial use licence; no general clause on automated access; scraping is named only as "reseller" activity | Read from a copy saved by hand (effective November 9, 2026). **Prohibits** any robot, spider or other manual or automatic process to retrieve or data mine the site. The site also returns "Access Denied" to a tool-driven Chrome, while loading normally by hand |

Details and what they mean for the design are in `docs/spike/P0.0-findings.md`. Outcome: no tool of ours reads either site. Lowe's is hand-entered (#19). Home Depot data is bought in from SerpApi's free plan (#20); SerpApi collects it from homedepot.com without Home Depot's stated permission, which Joyce accepted. This is research use and this section is not legal advice.

### Mitigation Strategies

- Run no scraper of our own; do **not** rotate user agents, use stealth plugins or use proxies. If a site refuses us, stop
- No tool reads lowes.com
- Keep volume small: about 20 API calls a run, and about 45 while compared products still wait for their product call, inside a counted monthly budget
- Archive every API response and imported file so nothing is fetched twice to fix a parser
- Keep the data private: research use only, nothing republished
- File import stays available as a fallback for either retailer

---

## 10. Phased Delivery Plan

### Phase 0 — POC: Batteries vs Home Depot + Dashboard

**Category:** Batteries | **Competitor:** Home Depot | **Output:** Web dashboard

The steps below replace 0a–0f from revision 1. The main change is the order: the feasibility spike comes first, because the old order built the database and dashboard before finding out whether Lowe's can be collected at all. Tasks and exit gates for each step are in design doc §15.

| Step | What | Was | Done when |
|------|------|-----|-----------|
| **P0.0** | Feasibility spike (throwaway) — **DONE 2026-11-24** | — new | A one-page findings note: acquisition mode per retailer, where each field can be read, and saved pages to use as test fixtures. Outcome: Home Depot through SerpApi, Lowe's by CSV. Original gate: If neither browser nor assisted mode works for Lowe's, stop and re-plan |
| **P0.1** | Foundation: repo, scaffold, schema, seeds, config, test setup — **DONE 2026-11-24** | 0a | A fresh clone installs, migrates, seeds and passes tests |
| **P0.2** | Dashboard shell + job runner (web app and worker) — **DONE 2026-11-24** | 0b | Starting a run from the dashboard drives a no-op job through every state; killing the worker mid-job and restarting resumes it; cancel works |
| **P0.3** | Acquisition layer + Home Depot through SerpApi (#20) — **DONE 2026-11-24** | 0d | A real Home Depot batteries run completes inside the monthly call budget; every response is archived and checked for store 6891; an interrupted run resumes without repeating calls; a quota or API error stops the job with a clear state |
| **P0.4** | Lowe's from the hand-entered CSV — **DONE 2026-11-25**, checked with a made-up sheet; no real sheet has been entered | 0c | The CSV imports with row-level validation errors shown in the dashboard; re-importing the same file changes nothing; a new week's prices add observations only |
| **P0.5** | Normalization — **DONE 2026-11-25** | — new | Exit criterion 2 below, checked on the full Home Depot run and the Lowe's sample after P0.4 |
| **P0.6** | Matching + review page + golden set — **BUILT 2026-11-26**; its exit criterion is open (see below) | 0e | Exit criterion 3 below |
| **P0.7** | Simulated costs, comparison, recommendations — **DONE 2026-11-27**, on made-up Lowe's prices | 0f | Exit criteria 4 and 5 below |
| **P0.8** | Second run a week later + hardening — **DONE 2026-11-27**; run 4 came three days after run 1, at the owner's request | — new | Exit criterion 6 below |

P0.0 comes first and P0.1 depends on it. P0.1 notes: the folder is not a git repository yet (initialize it first), and `create-next-app` refuses a folder that already contains `REQUIREMENTS.md` and `.claude/` — scaffold in a temporary folder and move the result into the repository root.

**Phase 0 exit criteria**

1. One full pipeline run completes from the dashboard with every stage's state visible.
2. At least 95% of in-scope products per retailer have a parsed price and complete attributes (size, chemistry, rechargeable, pack count).
3. Matching precision, from a one-time human audit of every auto-accepted `exact` and `equivalent` match in the first run: `exact` ≥ 0.98, `equivalent` ≥ 0.95, and zero false `exact` matches in the golden set. Recall is measured and reported, not gated.
4. Every recommendation is traceable to the two price observations, the match, the cost row and the strategy settings that produced it.
5. No recommendation violates the margin floor, and no product with a cost row is left below its floor.
6. A second weekly run adds observations without duplicating products or resurrecting rejected matches.

**Where Phase 0 stands (2026-11-27)**

Every build step is built. Home Depot's search has been read three times for real, on 24, 25 and 27 November 2026 (runs 1, 2 and 4). Run 4 is the only run that did every step in one go: run 1 came before the later steps were built, run 2 failed at its product calls and kept its search prices, and run 3 collected nothing. The Lowe's side has only ever been the made-up sheet in `data/simulated/`, and costs are simulated by design.

| Criterion | Where it stands |
|---|---|
| 1 | Met in the browser tests, which start a run from the dashboard and watch every step, against saved responses. Every real run was started from the command line; the dashboard shows their steps and jobs. |
| 2 | Met on what is on file. 153 of the 156 compared Home Depot products (98%) have both a price in their newest reading and complete attributes: 2 hide their price and 1 lacks an attribute. All 77 made-up Lowe's products have both. Not shown on real Lowe's products. |
| 3 | **Open.** Every pair the rules accepted agrees with its label, but the labels and the audit are Claude's, made at the owner's request on made-up Lowe's rows. A person has to label and audit once real Lowe's products are in. |
| 4 | Met. A recommendation opens to its two price readings, the match, the cost row and the strategy settings. |
| 5 | Met on both compared runs. No recommended price is under the 15% floor, and every price that stood under it is raised to it. The costs are simulated. |
| 6 | Met on 27 November. Run 4 added 77 Lowe's and 477 Home Depot price readings, duplicated no product and no reading, and left the 7 rejected pairs rejected. It came three days after the first run and two after the last search, not a week, and no product has been delisted on real data yet: that takes two searches in a row. |

**After the build (2026-11-27):** Claude tightened two recommendation rules and compared run 4 again under them. Only a same-item match moves a price now, and a competitor price in doubt holds ours. What changed, why, and the figures before and after are in revision 2.3; whose decision it is and how it stands is in Section 11 (#15 and Still Open, F). No exit criterion changed: criteria 4 and 5 are met under the new settings as they were under the old.

Described in this file or the design and not built: the category benchmark, the adjudicator's spend on the Settings page, approving or rejecting a recommendation, and confirming a flagged price in the dashboard. The adjudicator itself is built and tested against a stand-in, and is not connected, by decision: no model has been called.

**Not in Phase 0:** other retailers and categories; scheduling; a strategy editing screen (settings are displayed, and edited in a seed file); what-if simulator; product roles; strategies beyond match and beat-by-5%; MAP; shipping, loyalty and member pricing; image or embedding similarity; exports beyond one recommendations CSV; login; deployment; notifications.

### Phase 1 — Multi-Competitor, Single Category

Gate: Phase 1 is not planned in detail until Phase 0 has met its exit criteria. Amazon and Walmart are harder to collect than the two Phase 0 retailers, and the same no-evasion rules apply to them.

- [ ] Add Amazon + Walmart scrapers for Batteries
- [ ] Multi-competitor price comparison (Lowe's vs HD vs Amazon vs Walmart)
- [ ] Competitor price trend charts (weekly snapshots over time)
- [ ] Enhanced match validation UI (side-by-side product comparison)
- [ ] Export matches and comparisons to CSV (Phase 0 already exports recommendations)

### Phase 2 — Multi-Category Expansion
- [ ] Add Trash Bags, Light Bulbs, Toilets categories
- [ ] Category-specific attribute configs (pluggable per category)
- [ ] LLM-assisted matching tuned per category
- [ ] Category priority queue management in dashboard
- [ ] Scheduled weekly scraping (cron)

### Phase 3 — Pricing Strategy Engine
- [ ] Configurable pricing strategies per category / per product role
- [ ] Product role classification (KVI, profit generator, commodity, exclusive)
- [ ] Margin floor per category / per product role (a single 15% floor is already enforced in Phase 0)
- [ ] "What-if" simulator (drag price, see margin/revenue impact)
- [ ] Price change history and audit trail

### Phase 4 — Scale & Polish
- [ ] All 8 starter categories covered
- [ ] Automated pipeline with error handling and retry
- [ ] Executive summary dashboard (cross-category KPIs)
- [ ] Historical trend analytics
- [ ] ML-based match confidence tuning from human validations

---

## 11. Decisions

Rows 1–11 are from revision 1; rows 1, 3, 7, 8 and 10 were refined on 2026-11-23. Rows 12–16 were added and confirmed by Joyce on 2026-11-23. Rows 17–18 are design defaults that are cheap to change. Row 21 was decided by Joyce on 2026-12-03; the Home Depot store it names is Claude's choice, and the row says so. Row 15 was narrowed on 2026-11-27 by Claude, not by Joyce. On 2026-11-28 she asked whether it should go back and told Claude to do what it thought best; Claude kept it. The row says so.

| # | Decision | Options | Status | Resolution |
|---|----------|---------|--------|------------|
| 1 | Build vs buy data collection | Build scrapers / Use proxy API / Use data provider | **DECIDED** | Build our own (Playwright driving real Chrome), $0 data budget. See #12 for what "our own" may not include. Outcome after the spike: no scraper of our own (#19, #20) |
| 2 | MVP output format | CLI + CSV / Web dashboard / Both | **DECIDED** | **Frontend dashboard** — Next.js app showing each pipeline step visually |
| 3 | Matching approach | Rule-based only / Rule + LLM hybrid / Full LLM | **DECIDED** | Rule-based first (UPC > exact model > normalized attributes; no fuzzy model matching). Claude API only for same-brand pairs the rules cannot decide |
| 4 | First category | Batteries / Trash Bags / Light Bulbs | **DECIDED** | **Batteries** — commodity, clear attributes, easy to validate |
| 5 | First competitor | Home Depot / Amazon | **DECIDED** | **Home Depot** — biggest catalog overlap with Lowe's |
| 6 | Hosting / infra | Local only / Cloud (Vercel + Supabase) / VPS | **DECIDED** | Local dev ($0 budget) |
| 7 | LLM for matching | Claude API / OpenAI / Local model / No LLM | **DECIDED** | **Claude API** — optional, only for undecided same-brand pairs, not every SKU. See #13 |
| 8 | Pricing data granularity | National avg / Per-zip-code / Per-store | **DECIDED** — stores pending | **Per store:** one Lowe's store and one Home Depot store in the same metro. Which metro and which two stores: Joyce to choose |
| 9 | Update frequency | Real-time / Daily / Weekly | **DECIDED** | Weekly; started by hand in Phase 0 (#18) |
| 10 | Legal review needed? | Proceed cautiously / Get legal opinion first | **DECIDED** — read pending | Research use only, proceed cautiously. Joyce reads both Terms of Use pages before any automated request (Section 9) |
| 11 | Cost/margin data | Real data / Simulated | **DECIDED** | Simulated, generated once per SKU after real SKUs are scraped; exported as CSV |
| 12 | Anti-bot posture | Stealth + UA rotation / Honest browser | **DECIDED** | No stealth, no user-agent rotation, no proxies. We do not hide automation. Outcome after the spike: no scraper of our own at all (#19, #20). Originally: Real Chrome, headed, one profile. If blocked: stop, then assisted capture or file import |
| 13 | LLM spend | None / Capped / Uncapped | **DECIDED** | Optional. Hard cap per pipeline run, default $5. Model is configurable: default `claude-opus-5-5` at low effort (about $3 for a first full run, estimated); `claude-haiku-5-5` is the cheap alternative (about $0.10). The golden set decides whether the cheaper model is accurate enough |
| 14 | Batteries scope | Whole retail category / Consumer cells only | **DECIDED** | Single-size consumer cells: AA, AAA, C, D, 9V, coin/button, specialty (CR123A, 23A, N, AAAA), including rechargeable NiMH. Everything else is stored but out of scope |
| 15 | What may drive a recommendation | Any match / Exact only / Exact + equivalent | **DECIDED** 2026-11-23 as exact + equivalent. **Narrowed 2026-11-27 by Claude, and kept on 2026-11-28**, when Joyce asked whether it should go back and left the choice to Claude | Accepted `exact` matches only, confidence ≥ 0.85. An `equivalent` match (pack ratio 0.5–2×) is compared, shown and counted in the comparison figures, and moves no price. `comparable` (cross-brand) is display-only. Why it was narrowed: a larger pack costs less a cell, about 12% for each doubling at Home Depot, which is about as much as the largest change allowed in one run, so a change resting on another pack size could not be told from the difference between pack sizes. In run 4, 17 of the 53 changes under Match rested on one. Claude recommended this in its P0.7 and P0.8 reports and made the change when told to do the next steps. It is one strategy setting, `eligible_match_types`; `README.md`, "Changing a strategy", says how to put it back. To be looked at again once real Lowe's prices are in. If too few real products turn out to have a same-item match, the next step is to correct for pack size, or to act on another pack size only where the difference between pack sizes cannot explain the move. It is not to go back to the uncorrected rule |
| 16 | Margin definition | Markup on cost / Gross margin on price | **DECIDED** | Gross margin on price: (price − cost) ÷ price. Floor 15% |
| 17 | Marketplace (3P) offers | Include / Exclude | **DECIDED** | Record the seller where visible; exclude non-1P from comparison |
| 18 | Scheduling | Cron / Manual | **DECIDED** | Manual trigger in Phase 0 |
| 19 | Where Lowe's data comes from | Automated / Saved pages / Hand-entered / Different retailer | **DECIDED** 2026-11-23 | Hand-entered CSV sample of 60–100 in-scope batteries, refreshed weekly by Joyce. No tool reads lowes.com. Reason: Lowe's Terms prohibit automated retrieval and the site blocks it. Twelve other retailers were checked as replacements; none was usable for same-product battery matching (Section 4.1, findings note) |
| 20 | Home Depot collection | Own scraper / Data API / Saved pages / Hand-entered | **DECIDED** 2026-11-24 | A third-party data API: **SerpApi**, free plan (250 searches a month), pinned to store 6891 (Bronx Terminal). No manual step. Our own script-driven browser was tried once and refused by Home Depot, and under #12 we do not hide automation. Tested with four calls (findings note, Finding 6): store-level prices, model numbers, UPCs and pack quantities are returned. SerpApi collects from homedepot.com itself, without Home Depot's stated permission; Joyce accepted that trade-off |
| 21 | Whose prices are "ours" | Hand-entered Lowe's sheet / Fleet Farm's own pages / Neither | **DECIDED** 2026-12-03 by Joyce ("use fleet farm and compare with home depot instead of lowes") | **Fleet Farm** takes Lowe's seat, read from its own product pages. Of 26 retailers checked (findings note, Findings 3 and 7) it is the only one whose terms ban no automated access, whose `robots.txt` allows the pages, that answers a plain request sent under an honest name, and that sells name-brand batteries. A run reads `robots.txt`, the sitemap (again once a week) and about 150 battery pages, one request every 5 seconds under `price-research-check/0.1`; the first refusal or bot check stops it and leaves the site alone for a day, and nothing is retried around it (#12). The price is the site's online price; its pages name no store. Fleet Farm's licence is for "personal, noncommercial use", which fits this private tool. **Home Depot is pinned to store 4928 (East Appleton, WI 54915)**, in Fleet Farm's home market, rather than the Bronx: Claude's choice on 2026-12-03, since Home Depot prices differ by store and Fleet Farm trades in the Upper Midwest only; another store is pinned with `HOMEDEPOT_STORE_ID` and `HOMEDEPOT_STORE_ZIP` on a new database. Lowe's stays possible with `SELF_RETAILER=lowes`, on a database of its own: real and made-up "us" prices never share one, so the database of 22 November to 3 December, with the made-up Lowe's sheet, is kept in `data/archive/` |

### Still Open

| # | Item | Who | Needed by |
|---|------|-----|-----------|
| A | Stores (#8). With Fleet Farm as ours (#21): its online price, and Home Depot store 4928, East Appleton, WI (Claude's choice). With Lowe's: Home Depot store 6891, Bronx Terminal, and the Lowe's store she reads prices for | Joyce | P0.4 |
| B | ~~Read both Terms of Use pages~~ Done 2026-11-23; outcome is decisions #19 and #20 | — | — |
| C | App at the repository root or in a subdirectory. Default if nothing is said: repository root | Joyce | P0.1 |
| D | ~~How Home Depot data comes in~~ Done 2026-11-24: SerpApi (#20) | — | — |
| E | Whether SerpApi can browse a Home Depot subcategory directly (`hd_filter_tokens`). If not, one keyword search per battery size plus a scope filter | First call of P0.3 | P0.3 |
| F | ~~Whether the two rules Claude tightened on 2026-11-27 stay~~ Settled 2026-11-28: Joyce asked whether they should go back and left the choice to Claude, which kept both. To be looked at again once real Lowe's prices show how many products have only another pack size (#15) | — | — |

---

## 12. Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| The data API's free plan changes, ends or stops returning Home Depot data | Medium | High | Source is swappable behind one interface (Bright Data and Apify are the next candidates); every response archived; file import as a fallback; calls counted against the monthly budget |
| The Lowe's side is a hand-entered sample, not the catalog | Certain | Medium | Sampling rule fixed before the first entry; every KPI labelled as describing the sample; row-level validation on import |
| Low match accuracy for complex categories | Medium | High | Start with commodities, use LLM for hard cases, human validation |
| Competitor site redesign breaks scrapers | High | Medium | Modular scraper design; archived pages allow re-parsing; a drift check stops the run when extraction quality drops; failures shown in the dashboard |
| Few exact model overlaps (Home Depot UPCs are available through the API; Lowe's UPCs only if Joyce can read one on the page) | High | Medium | `equivalent` (same product, different pack) rule; coverage reported by match type. Re-plan if exact + equivalent coverage is under 30% |
| Legal pushback on scraping | Medium | High | Check ToS, use public data only, consider data providers |
| Scope creep across categories | High | Medium | Strict phase gates, one category fully working before next |
| Cost escalation (LLM only — there are no proxies) | Low | Low | $5 hard cap per run, cached answers, LLM optional |
| Stale data leading to bad recommendations | Medium | High | Both prices at most 10 days old and observed within 72 hours of each other, otherwise no recommendation |
| The pinned store silently changes mid-run | Medium | High | Every page is checked for the pinned store; a mismatch aborts the run |

---

## 13. Glossary

| Term | Definition |
|------|-----------|
| **SKU** | Stock Keeping Unit — unique product identifier |
| **UPC** | Universal Product Code — barcode number |
| **PDP** | Product Detail Page — the full page for a single product |
| **PLP** | Product Listing Page — category/search results page with many products |
| **KVI** | Known Value Item — products customers know the "right" price for |
| **MAP** | Minimum Advertised Price — brand-enforced price floor |
| **Price Index** | 100 × sum of our prices ÷ sum of matched competitor prices at our pack size (100 = parity, below 100 = we are cheaper) |
| **Gross margin** | (price − cost) ÷ price. The margin floor uses this, not markup on cost |
| **Match type** | What two matched products are to each other: exact, equivalent, comparable or undetermined |
| **Pack ratio** | Larger pack count ÷ smaller pack count for a matched pair |
| **Pinned store** | The one store per retailer whose prices we read |
| **GPF** | Gallons Per Flush (toilets) |
| **1P** | First-party (sold by the retailer directly) |
| **3P** | Third-party (marketplace seller) |

---

## Next Steps

> All 20 decisions are DECIDED; #15 was narrowed by Claude on 2026-11-27 and kept on 2026-11-28, when Joyce left the choice to Claude. Open items are in Section 11 under "Still Open".

1. ~~Review this doc together~~ DONE
2. ~~Make decisions on Section 11~~ DONE (2026-11-23)
3. ~~Engineering design and implementation plan~~ DONE — see the design doc linked at the top
4. ~~Read both Terms of Use pages~~ DONE — Lowe's is hand-entered (#19)
5. ~~P0.0: Feasibility spike~~ DONE (2026-11-24) — Home Depot through SerpApi (#20); results and test fixtures in `docs/spike/P0.0-findings.md` and `spike/fixtures/serpapi/`
6. **Joyce: start the Lowe's CSV** — template at `data/lowes-batteries-template.csv`; can run in parallel with step 7
7. ~~P0.1 foundation~~ — done 2026-11-24 (`README.md` has the setup commands)
8. ~~P0.2 dashboard shell and job runner~~ — done 2026-11-24 (the pipeline steps ran placeholder jobs until each real stage was built)
9. ~~P0.3 → P0.8~~ — built 2026-11-24 to 2026-11-27, in the order given in Section 10. Not every exit gate is closed: see "Where Phase 0 stands" there
10. **Open after the build:** the real Lowe's sheet (step 6); then a person's labels and audit of the matches on those products (exit criterion 3); and the next run, which decides whether the 9 Home Depot products missing on 27 November are delisted

Do **not** start with "Phase 0a: `npx create-next-app`" from the old handoff note. That order is superseded by Section 10.

---

## Revision history

### Revision 2 — 2026-11-23

Made after an engineering review found the document was not buildable as written. Revision 1 is at `docs/archive/REQUIREMENTS-v1-2026-11-22.md`.

| Area | Revision 1 | Revision 2 | Why |
|------|-----------|------------|-----|
| Anti-bot | "Playwright stealth", "rotate user agents", proxies listed as a risk mitigation | No stealth, no rotation, no proxies; stop when blocked; assisted and import fallbacks (4.4, #12) | Contradicted "respect robots.txt / polite scraping" and the $0 budget |
| Lowe's catalog | Assumed scrapeable; scrapers scheduled third | Not assumed; feasibility spike is step one (4.1, Section 10) | lowes.com returns 403 to non-browser clients |
| Pricing granularity | "Single zip (national default)" | One pinned store per retailer, same metro (#8) | Both retailers price per store; no national default exists |
| Batteries scope | Undefined | Single-size consumer cells (Section 3, #14) | The retail category includes tool packs, automotive, chargers |
| Match tiers | Five tiers, each with a confidence range; Tier 2 defined two ways | Match type and confidence are separate; four types; benchmark and no-match are not pairs (5.1) | A tier is not a confidence level; two tiers were not product pairs |
| Model matching | Fuzzy (edit distance) | Exact only (5.3) | `MN1500B24` (AA) vs `MN2400B24` (AAA) differ by two characters |
| Normalization | Not mentioned | Explicit stage before matching (5.3, 8.3) | Raw specs differ between retailers |
| Recommendation eligibility | Open question | `exact` + `equivalent`, confidence ≥ 0.85, pack ratio 0.5–2× (#15) | Phase 0f could not be built without it |
| Margin floor | "cost + X%" in one place, "15% margin" in another | Gross margin on price, 15% (6.3, #16) | The two definitions give different prices ($11.50 vs $11.77 at $10 cost) |
| Constraint order | Undefined | Floor > max change > ending > target (6.4) | Rounding to .97 after applying the floor can break the floor |
| KPIs | Named, not defined | Defined, with a freshness rule (7.2) | Price index, coverage and win rate each had several possible meanings |
| Budget | $0 | $0 for data; optional LLM spend capped at $5 per run (#13) | Claude API calls are not free |

### Revision 2.1 — 2026-11-24

Made after the feasibility spike (P0.0). Evidence is in `docs/spike/P0.0-findings.md`.

| Area | Revision 2 | Revision 2.1 | Why |
|------|-----------|--------------|-----|
| Lowe's data | Scraped, mode to be chosen in the spike | Hand-entered CSV sample of 60–100 batteries, refreshed weekly (4.1, #19) | Lowe's Terms prohibit automated retrieval and the site blocks it |
| Home Depot data | Our own honest browser | SerpApi data API, free plan, store 6891 (4.4, #20) | Home Depot refused the script-driven browser; we do not hide automation |
| Acquisition modes | Browser / assisted / import | API / import (4.4) | Neither site serves our own automation |
| Build order | P0.3 Lowe's scraper, P0.4 Home Depot scraper | P0.3 Home Depot through the API, P0.4 Lowe's CSV import (Section 10) | Follows from the two rows above |
| Home Depot identifiers | No UPC assumed; size and pack count parsed from titles | UPC, pack quantity and specifications come from the API (Finding 6) | Verified by a test call |
| Architecture | Scrapes triggered from Next.js routes; cron | Separate worker process; jobs table; manual trigger (8.1) | Long browser jobs do not survive inside a web request; laptop cron skips runs |
| Data model | Seven tables, `JSONB` | Fifteen tables, defined in the design doc (8.2) | Missing store, seller, availability, fetch state, review state, costs, runs. In SQLite, JSON is stored as text |
| Pipeline | Eight steps incl. "execute"; review after recommend | Five visible stages; review inside Match; no execute step (8.3) | Recommendations only; matches must be reviewed before they are compared |
| Stack versions | "Next.js 14+", "Drizzle ORM (or Prisma)" | Current stable Next.js; Drizzle (8.1) | 14 is two majors old; one ORM must be chosen |
| Build order | 0a setup → 0b dashboard → 0c/0d scrapers → 0e → 0f | P0.0 spike → P0.1 … P0.8, with exit criteria (Section 10) | The riskiest unknown was scheduled after the infrastructure |
| Status | Header "Discovery / Brainstorming", footer "Ready to build" | One status line; open items listed in Section 11 | Contradictory |

### Revision 2.2 — 2026-11-27

Made at the end of the build (P0.8), to bring this file in line with what was built. No decision changed.

| Area | Revision 2.1 | Revision 2.2 | Why |
|------|--------------|--------------|-----|
| Status | "The build continues at P0.3" | Every step is built; where each exit criterion stands is in Section 10 | The build went on to P0.8 |
| Call volume | About 13 listing calls a refresh (4.4, Section 9) | About 20, and about 45 a run while product calls are outstanding | One "batteries" search runs to 19 or 20 pages; product calls are held to 25 a run |
| Data model | Fifteen tables (8.2) | Twenty: the build added five | A worker lease, the price sheets and their refused rows, and the golden set |
| Stepper | Categories > Scrape > … (8.3) | Categories > Collect > … | Nothing is scraped |
| Category benchmark | Computed in the Compare stage (5.1) | Not built in Phase 0 | Left out in P0.7 |
| Simulated sheet | 77 made-up rows (4.1) | 77 products on three dates | A second and a third date were added for the later runs |
| Discovery answer on budget | "Build our own scrapers" (Section 1) | Points to #19 and #20 | The answer predated the spike |

### Revision 2.3 — 2026-11-27

Made the same day as revision 2.2, after run 4. **Both changes are Claude's.** Claude recommended them in its reports on P0.7 and P0.8 and made them when Joyce said to do the next steps. She did not confirm either by name, and the first changes a decision she confirmed on 2026-11-23. On 2026-11-28 she asked whether the rules should go back and told Claude to do what it thought best; Claude kept both, for the reasons in the table. Both are settings of the strategies, and each is put back with one line (`README.md`, "Changing a strategy"). Every figure below rests on made-up Lowe's prices and simulated costs.

| Area | Revision 2.2 | Revision 2.3 | Why |
|------|--------------|--------------|-----|
| Recommendation eligibility (5, 6.4, #15) | `exact` and `equivalent` matches move a price | `exact` only. `equivalent` is compared, shown and counted in the comparison figures, and holds | A larger pack costs less a cell, about 12% for each doubling at Home Depot. That is about as much as the largest change allowed in one run (15%), so a change resting on another pack size cannot be told from the difference between pack sizes. In run 4, 17 changes under each strategy rested on one |
| Competitor price in doubt (6.4) | Flagged; the price still moved ours | Holds ours when the price stands apart from the one other pack size near it and its stock is not shown. Either doubt alone still only flags | One nearby pack size cannot say which of two prices is the odd one, and a listing that hides its stock may not be on sale. In run 4 this holds one price, which had been cut by the full 15% |
| Run 4 under Match | 25 cuts, 28 rises, 24 holds; +$138.80 a week | 13 cuts, 23 rises, 41 holds; +$238.21 a week | Compared again under the new settings; no call was made |
| Run 4 under Beat by 5% | 39 cuts, 22 rises, 16 holds; −$499.52 a week | 26 cuts, 18 rises, 33 holds; −$318.93 a week | As above |
| Status of #15 | DECIDED by Joyce | Narrowed by Claude on 2026-11-27 and kept on 2026-11-28, when Joyce left the choice to Claude | A decision the owner confirmed does not change without a record of who changed it |

### Revision 2.4 — 2026-12-03

Joyce chose Fleet Farm as "us" in place of Lowe's: "use fleet farm and compare with home depot instead of lowes, replace data with real ones we can scrape from the website". She also allowed one Home Depot collection through SerpApi for the first run.

| Area | Revision 2.3 | Revision 2.4 | Why |
|------|--------------|--------------|-----|
| Whose prices are "us" (#19, #21) | Lowe's, from a hand-entered sheet; only a made-up sheet was ever entered | Fleet Farm, read from its own product pages; Lowe's stays possible with `SELF_RETAILER=lowes` on a database of its own | Lowe's cannot be read automatically, and no real sheet was entered. Fleet Farm is the only one of 26 retailers checked that allows honest automated collection (findings note, Finding 7) |
| Our own collector (#1, #12) | None: "no scraper of our own at all" | One, for Fleet Farm only: `robots.txt` honoured, one request every 5 seconds, an honest user agent, the first refusal stops it and nothing is retried | Fleet Farm's terms ban no automated access and its site answers plain requests. #12 holds as it stood: nothing is hidden |
| Home Depot store (#8, open item A) | 6891, Bronx Terminal | 4928, East Appleton, WI 54915: Claude's choice | Home Depot prices differ by store, and Fleet Farm trades in the Upper Midwest only. The Bronx store stays the one for the Lowe's mode |
| The database | Real Home Depot runs 1 to 4 beside the made-up Lowe's sheet | A fresh one; the old one is kept in `data/archive/` | Real and made-up "us" prices never share a database |

