# Pricing Intelligence Agent — Requirements & Discovery Doc

> **Status:** Discovery / Brainstorming
> **Last Updated:** 2026-11-22
> **Owner:** Joyce

---

## 1. Vision & Objectives

**One-liner:** An agent that monitors competitor pricing across home improvement retailers, matches SKUs (exact or similar), and recommends pricing adjustments for Lowe's.

### Key Questions — ANSWERED

- [x] **What is the primary business goal?** Research tool — explore competitive pricing dynamics and recommendation strategies
- [x] **Who is the end user?** Researcher / analyst (Joyce)
- [x] **What does "success" look like in 6 months?** Cover 8+ categories, full competitor map, weekly-updated pricing recommendations
- [x] **Is this an internal tool, a SaaS product, or a consulting deliverable?** Research project
- [x] **What pricing authority does the user have?** N/A — recommendations only, no real price changes
- [x] **Cost/margin data?** Simulated. Once real SKUs are scraped, generate a CSV with simulated cost, margin, and volume data
- [x] **Budget?** $0 — no paid proxy services or data providers. Build our own scrapers
- [x] **Update frequency?** Weekly scrape cadence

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
- [ ] **Do we track marketplace sellers** (Amazon 3P, Walmart Marketplace) or only 1P/retailer-sold?
- [ ] **Regional pricing?** Home Depot and Lowe's both have zip-code-based pricing. Do we need to account for this?
- [ ] **Do we track in-store-only pricing** or just online?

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

### Key Questions

- [ ] **Who controls the priority queue?** Manual UI? Config file? Database?
- [ ] **How do we define "category"?** Use Lowe's own taxonomy? Create our own? Map across retailers?
- [ ] **How many SKUs per category do we realistically need to cover?** Top 100 by revenue? All of them?
- [ ] **Should we start with a single category end-to-end (vertical slice) or build horizontal infrastructure first?**
- [ ] **Are there categories that are "off limits"?** (e.g., private label, services, installed products)

---

## 4. Data Acquisition — Scraping & Collection

### 4.1 Lowe's Catalog (Our SKU List)

**Source options:**
- Scrape lowes.com category pages to get product listings
- Lowe's product API (if one exists publicly)
- Product data feed / sitemap.xml parsing
- Manual CSV upload (for initial prototype)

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
| Home Depot | Moderate (Akamai) | Heavy JS rendering | May need headless browser |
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

### Key Questions — PARTIALLY ANSWERED

- [x] **Build vs. buy for data collection?** Build our own scrapers ($0 budget)
- [x] **Budget for data acquisition?** $0 — no paid services
- [x] **How often do we need to scrape?** Weekly
- [ ] **How do we handle rate limiting and IP rotation?** Polite scraping with delays, single IP for research scale
- [ ] **What about anti-bot detection?** Playwright stealth as first attempt; if blocked, evaluate options
- [ ] **Do we need historical pricing data?** Yes — store each weekly scrape to build trend data over time
- [ ] **How do we handle out-of-stock items?** Flag as OOS, still track price if displayed
- [ ] **Regional pricing:** Start with single zip code (national default), revisit later

---

## 5. SKU Matching Engine — The Core Intelligence

This is the hardest and most valuable part of the system.

### 5.1 Matching Tiers

```
Tier 1: EXACT MATCH (Confidence: 95-100%)
  - Same UPC/EAN barcode
  - Same brand + exact model number
  - Example: "Duracell CopperTop AA 24-pack (MN1500B24)" at Lowe's = same at Home Depot

Tier 2: EQUIVALENT MATCH (Confidence: 75-94%)
  - Same brand, same product line, same key specs, different packaging/bundle
  - Example: Duracell AA 24-pack vs Duracell AA 20-pack (need per-unit normalization)

Tier 3: COMPARABLE MATCH (Confidence: 50-74%)
  - Different brand, same category, similar specs
  - Example: Duracell AA 24-pack vs Energizer AA 24-pack
  - Requires attribute-level comparison

Tier 4: CATEGORY BENCHMARK (Confidence: 25-49%)
  - No direct match found, but we know category avg pricing
  - Example: "No exact ceiling fan match, but similar 52" fans with lights avg $180-$250"

Tier 5: NO MATCH (Confidence: 0-24%)
  - Unique/exclusive product, no reasonable comparison
  - Example: Lowe's exclusive Allen + Roth ceiling fan with no equivalent
```

### 5.2 Category-Specific Matching Attributes

| Category | Key Matching Attributes |
|----------|------------------------|
| **Batteries** | Chemistry (alkaline/lithium), Size (AA/AAA/C/D/9V), Pack count, Brand |
| **Trash Bags** | Gallon size, Count, Thickness (mil), Drawstring Y/N, Scented Y/N, Brand |
| **Light Bulbs** | Bulb type (LED/CFL/incandescent), Wattage equiv, Lumens, Color temp (K), Base type, Pack count |
| **Toilets** | Flush type (single/dual), GPF, Bowl shape (round/elongated), Height (standard/comfort), Rough-in, Brand, 1-piece vs 2-piece |
| **Ceiling Fans** | Blade span (inches), Light kit Y/N, Indoor/outdoor, Motor type (AC/DC), Remote Y/N, Smart features, Style |
| **Power Tools** | Voltage, Battery platform, Tool type, Brushless Y/N, Kit vs bare, Brand |
| **Paint** | Type (interior/exterior), Finish (flat/eggshell/satin/semi-gloss/gloss), Size (gallon/quart), Base, Brand |
| **Lumber** | Dimensions, Length, Species, Treatment (pressure-treated/untreated), Grade |

### 5.3 Matching Algorithm Approaches

| Approach | Description | When to Use |
|----------|-------------|-------------|
| **UPC Lookup** | Direct barcode match | Best case, highest confidence |
| **Model Number Fuzzy Match** | Edit distance on manufacturer model numbers | Same-brand products |
| **Attribute Vector Similarity** | Encode attributes as vectors, cosine similarity | Cross-brand matching |
| **LLM-Assisted Matching** | Feed product titles + attributes to an LLM, ask "are these the same?" | Ambiguous cases, validation |
| **Image Similarity** | Compare product images using embeddings | Visual products (fans, fixtures) |
| **Title Similarity (TF-IDF / Embeddings)** | NLP on product titles | Quick first-pass filtering |

### Key Questions

- [ ] **What confidence threshold triggers a recommendation?** 70%? 80%? 90%?
- [ ] **Who validates matches?** Fully automated or human-in-the-loop?
- [ ] **How do we handle multi-packs vs singles?** Normalize to per-unit pricing?
- [ ] **How do we handle bundles/kits?** (e.g., tool + battery + charger kit)
- [ ] **Private label mapping?** Lowe's has Kobalt, Allen+Roth, Harbor Breeze, Project Source. Home Depot has Husky, Hampton Bay, HDX, Glacier Bay. Are these comparable?
- [ ] **How much LLM usage is acceptable for matching?** Cost per match at scale?
- [ ] **Do we need a "matching training set"?** Manually matched pairs to validate our algorithm?
- [ ] **How do we handle product variants?** (colors, sizes within same product family)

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

- **Minimum margin floor** (never sell below cost + X%)
- **MAP (Minimum Advertised Price)** — some brands enforce this
- **Maximum price change per period** (avoid shocking customers with big swings)
- **Price change cooldown** (don't change same SKU more than once per week?)
- **Bundle coherence** (if you drop the drill price, should the kit price also drop?)
- **Promotional calendar awareness** (don't undercut your own upcoming sale)

### Key Questions — PARTIALLY ANSWERED

- [x] **Do we have access to Lowe's cost data / margin data?** No — will use **simulated data** (generate CSV with fake cost/margin/volume once real SKUs are scraped)
- [ ] **What pricing strategies does Lowe's currently use?** Research — will model multiple strategies and compare outcomes
- [x] **How are price changes actually implemented?** N/A — research only, output is recommendations
- [x] **Who approves price changes?** N/A — no real approvals, just analysis
- [ ] **How do we handle MAP violations by competitors?** Flag them in output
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

- **Price Index** — Our avg price vs competitor avg (100 = parity, <100 = cheaper)
- **Coverage** — % of our SKUs with a matched competitor product
- **Win Rate** — % of SKUs where we're the cheapest option
- **Opportunity Size** — Estimated revenue impact of recommended changes
- **Match Confidence Distribution** — How many Tier 1 vs 2 vs 3 matches do we have?
- **Price Change Velocity** — How quickly are competitors changing prices?

### 7.3 Reporting / Export

- [ ] CSV/Excel export of all matches and recommendations
- [ ] Scheduled email reports (weekly category summaries)
- [ ] API for integration with existing pricing systems
- [ ] PDF reports for executive review

### Key Questions

- [ ] **What's the MVP output?** Spreadsheet? Web dashboard? CLI report?
- [ ] **Do users need real-time alerts** when a competitor drops price on a key item?
- [ ] **What level of detail do executives want vs. category managers?**
- [ ] **Integration with existing tools?** (Slack alerts, email, internal pricing systems)

---

## 8. Technical Architecture (High-Level)

### 8.1 Proposed Stack

```
Scraping Layer:       Playwright (no paid proxies — polite scraping with delays)
Queue / Scheduler:    Cron jobs (simple, no Redis needed for weekly cadence)
Matching Engine:      TypeScript, rule-based (UPC > model > attributes) + Claude API for ambiguous
Data Storage:         SQLite (local, zero-cost, sufficient for research scale)
Simulated Data:       CSV files for cost, margin, volume (generated after real SKU scrape)
API Layer:            Next.js API routes (server actions for scrape triggers, data queries)
Frontend:             Next.js 14+ App Router + Tailwind + shadcn/ui
                      - Step-by-step pipeline view (scrape > match > compare > recommend)
                      - Category management with priority queue
                      - SKU match review interface
                      - Pricing recommendation dashboard
Notifications:        None for MVP
```

### 8.2 Data Model (Simplified)

```
retailers        — id, name, website, scrape_config
categories       — id, name, parent_id, priority, status
products         — id, retailer_id, category_id, sku, upc, title, brand, model, url, attributes (JSONB)
prices           — id, product_id, price, sale_price, promo_text, scraped_at, zip_code
matches          — id, source_product_id, target_product_id, confidence, match_tier, matched_by, validated
price_recommendations — id, product_id, current_price, recommended_price, strategy, competitor_price, match_id, status
scrape_jobs      — id, retailer_id, category_id, status, started_at, completed_at, items_scraped, errors
```

### 8.3 Pipeline Flow

```
1. CATALOG SYNC     — Scrape Lowe's category to get our SKU list
2. COMPETITOR CRAWL  — For each category, scrape competitor listings
3. MATCH             — Run matching engine (UPC > model > attributes > LLM)
4. PRICE COMPARE     — Calculate price gaps, indexes, positions
5. STRATEGY APPLY    — Apply configured pricing rules
6. RECOMMEND         — Generate prioritized action list
7. REVIEW            — Human reviews (optional) and approves
8. EXPORT / EXECUTE  — Push to pricing system or export
```

### Key Questions

- [ ] **Hosting?** Local dev first, then deploy where? Vercel? AWS? Self-hosted?
- [ ] **How much data are we storing?** Need to estimate DB size
- [ ] **Do we need a job queue or is cron sufficient for MVP?**
- [ ] **LLM costs:** If we use Claude for matching, what's the per-SKU cost at scale?
- [ ] **Caching strategy?** How long are scraped prices valid?

---

## 9. Legal & Ethical Considerations

### Critical Questions

- [ ] **Is scraping these retailer websites legal?** (Check robots.txt, ToS for each)
- [ ] **Do we need to comply with CFAA (Computer Fraud and Abuse Act)?**
- [ ] **Are there data licensing agreements** we could use instead of scraping?
- [ ] **Price-fixing / antitrust concerns?** We're recommending prices based on competitors — need legal review
- [ ] **Rate limiting / politeness:** How do we avoid degrading competitor websites?
- [ ] **Data retention:** How long do we keep scraped data? GDPR/CCPA implications?

### Mitigation Strategies

- Respect robots.txt
- Throttle requests (1-3 seconds between requests minimum)
- Rotate user agents
- Don't scrape behind login walls
- Cache aggressively to minimize requests
- Consider data provider partnerships as alternative

---

## 10. Phased Delivery Plan

### Phase 0 — POC: Batteries vs Home Depot + Dashboard

**Category:** Batteries | **Competitor:** Home Depot | **Output:** Web dashboard

#### 0a. Project Setup
- [ ] Initialize Next.js app with TypeScript, Tailwind, shadcn/ui
- [ ] Set up SQLite database with Drizzle ORM (or Prisma)
- [ ] Define data models (retailers, categories, products, prices, matches, recommendations)
- [ ] Seed retailers table (Lowe's, Home Depot)
- [ ] Seed categories table (Batteries with subcategories)

#### 0b. Dashboard Shell
- [ ] Layout: sidebar nav + main content area
- [ ] **Pipeline view** — visual stepper showing: Categories > Scrape > Match > Compare > Recommend
- [ ] **Category management page** — list categories, set priority, toggle active
- [ ] Empty states for each page (ready to fill with data)

#### 0c. Lowe's Batteries Scraper
- [ ] Scrape Lowe's batteries category listing page (PLP)
- [ ] Extract product cards (title, price, URL, brand, model)
- [ ] Follow links to PDPs and extract detailed attributes (chemistry, size, pack count, UPC)
- [ ] Store in SQLite products + prices tables
- [ ] Dashboard: show scraped Lowe's products in a table with filters

#### 0d. Home Depot Batteries Scraper
- [ ] Same flow as 0c but for homedepot.com
- [ ] Handle HD-specific page structure and anti-bot
- [ ] Store in same products table with retailer_id = Home Depot
- [ ] Dashboard: show scraped HD products alongside Lowe's

#### 0e. Matching Engine (Batteries)
- [ ] Tier 1: Exact match by UPC or brand + model number
- [ ] Tier 2: Same brand, fuzzy model match + attribute similarity
- [ ] Tier 3: Cross-brand attribute match (chemistry + size + pack count)
- [ ] Claude API fallback for ambiguous Tier 2/3 candidates
- [ ] Confidence scoring (0-100%)
- [ ] Store matches in matches table
- [ ] Dashboard: match review page — show pairs, confidence, approve/reject

#### 0f. Price Comparison & Recommendations
- [ ] Calculate price gap per matched pair ($ and %)
- [ ] Calculate price index (Lowe's vs HD, 100 = parity)
- [ ] Generate simulated cost/margin CSV for Lowe's battery SKUs
- [ ] Apply basic pricing strategies (match, beat by 5%, floor at 15% margin)
- [ ] Dashboard: recommendation view — sortable table of suggested price changes
- [ ] Dashboard: summary stats (price index, win rate, coverage %, opportunity size)

### Phase 1 — Multi-Competitor, Single Category
- [ ] Add Amazon + Walmart scrapers for Batteries
- [ ] Multi-competitor price comparison (Lowe's vs HD vs Amazon vs Walmart)
- [ ] Competitor price trend charts (weekly snapshots over time)
- [ ] Enhanced match validation UI (side-by-side product comparison)
- [ ] Export to CSV

### Phase 2 — Multi-Category Expansion
- [ ] Add Trash Bags, Light Bulbs, Toilets categories
- [ ] Category-specific attribute configs (pluggable per category)
- [ ] LLM-assisted matching tuned per category
- [ ] Category priority queue management in dashboard
- [ ] Scheduled weekly scraping (cron)

### Phase 3 — Pricing Strategy Engine
- [ ] Configurable pricing strategies per category / per product role
- [ ] Product role classification (KVI, profit generator, commodity, exclusive)
- [ ] Margin floor enforcement with simulated cost data
- [ ] "What-if" simulator (drag price, see margin/revenue impact)
- [ ] Price change history and audit trail

### Phase 4 — Scale & Polish
- [ ] All 8 starter categories covered
- [ ] Automated pipeline with error handling and retry
- [ ] Executive summary dashboard (cross-category KPIs)
- [ ] Historical trend analytics
- [ ] ML-based match confidence tuning from human validations

---

## 11. Open Decisions — Need Input

| # | Decision | Options | Status | Resolution |
|---|----------|---------|--------|------------|
| 1 | Build vs buy data collection | Build scrapers / Use proxy API / Use data provider | **DECIDED** | Build our own (Playwright), $0 budget |
| 2 | MVP output format | CLI + CSV / Web dashboard / Both | **DECIDED** | **Frontend dashboard** — Next.js app showing each pipeline step visually |
| 3 | Matching approach | Rule-based only / Rule + LLM hybrid / Full LLM | **DECIDED** | Rule-based first (UPC > model > attributes), Claude API for Tier 2/3 ambiguous matches |
| 4 | First category | Batteries / Trash Bags / Light Bulbs | **DECIDED** | **Batteries** — commodity, clear attributes, easy to validate |
| 5 | First competitor | Home Depot / Amazon | **DECIDED** | **Home Depot** — biggest catalog overlap with Lowe's |
| 6 | Hosting / infra | Local only / Cloud (Vercel + Supabase) / VPS | **DECIDED** | Local dev ($0 budget) |
| 7 | LLM for matching | Claude API / OpenAI / Local model / No LLM | **DECIDED** | **Claude API** — only for ambiguous Tier 2/3 matches, not every SKU |
| 8 | Pricing data granularity | National avg / Per-zip-code / Per-store | **DECIDED** | Single zip (national default) |
| 9 | Update frequency | Real-time / Daily / Weekly | **DECIDED** | Weekly |
| 10 | Legal review needed? | Proceed cautiously / Get legal opinion first | **DECIDED** | Research use only, proceed cautiously |
| 11 | Cost/margin data | Real data / Simulated | **DECIDED** | Simulated CSV after scraping real SKUs |

---

## 12. Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|------------|
| Anti-bot detection blocks scraping | High | High | Use proxy rotation, scraping APIs, respect rate limits |
| Low match accuracy for complex categories | Medium | High | Start with commodities, use LLM for hard cases, human validation |
| Competitor site redesign breaks scrapers | High | Medium | Modular scraper design, monitoring, alerts on failures |
| Legal pushback on scraping | Medium | High | Check ToS, use public data only, consider data providers |
| Scope creep across categories | High | Medium | Strict phase gates, one category fully working before next |
| Cost escalation (LLM + proxies) | Medium | Medium | Budget per-category, monitor costs, optimize prompts |
| Stale data leading to bad recommendations | Medium | High | Track scrape freshness, flag stale data, don't recommend on old data |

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
| **Price Index** | Ratio of our price to competitor average (100 = parity) |
| **GPF** | Gallons Per Flush (toilets) |
| **1P** | First-party (sold by the retailer directly) |
| **3P** | Third-party (marketplace seller) |

---

## Next Steps

> All 11 decisions are now DECIDED. Ready to build.

1. ~~Review this doc together~~ DONE
2. ~~Make decisions on Section 11~~ ALL DECIDED
3. **Phase 0a: Project setup** — Initialize Next.js + SQLite + data models
4. **Phase 0b: Dashboard shell** — Layout, pipeline view, category management
5. **Phase 0c: Lowe's scraper** — Batteries category, PLP + PDP extraction
6. **Phase 0d: Home Depot scraper** — Same flow for HD
7. **Phase 0e: Matching engine** — UPC > model > attributes > Claude API
8. **Phase 0f: Comparison + recommendations** — Price gaps, strategies, dashboard views
