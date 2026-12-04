# Pricing Intelligence

A local tool that compares our prices with The Home Depot's and recommends price changes: batteries, and since 4 December 2026 trash bags, light bulbs and power tools. Single user, runs on one laptop.

"Our" prices are **Fleet Farm's**, read from its own product pages (decision 21 of `REQUIREMENTS.md`, 3 December 2026), compared with Home Depot store 4928 in East Appleton, Wisconsin. Until then they were Lowe's, typed into price sheets; that mode remains (`SELF_RETAILER=lowes`), and the database of that time, which held a made-up Lowe's sheet, is kept in `data/archive/`.

- What it must do: [`REQUIREMENTS.md`](REQUIREMENTS.md)
- How it is built, and the build order: the engineering design doc (linked from `REQUIREMENTS.md`)
- What the feasibility spike found: [`docs/spike/P0.0-findings.md`](docs/spike/P0.0-findings.md)

## Status

**4 December 2026, evening: three more categories, ready to collect.** The owner asked for "all three, trash bags, light bulbs, and power tools", chosen from what Fleet Farm's sitemap and Home Depot both carry. Each is a root category with a profile of its own (see "Categories" below). Nothing has been collected for them yet: a first run of each reads Fleet Farm's pages and spends Home Depot data API calls, and waits for the owner's word.

| Category | Fleet Farm pages its filter picks from the sitemap | Home Depot searches, capped | Same item by |
|---|---|---|---|
| Trash bags | 101 (Glad, Hefty, Iron Hold, Ruffies, Fleet Farm's own…) | "trash bags", 8 pages and 5 product calls a run | barcode, model number, or one line of one capacity, type, closure and count |
| Light bulbs | 429 (GE 327, Satco 71…) | "led light bulbs", 8 pages and 5 product calls | barcode, model number, or one line of one shape, brightness, colour and count |
| Power tools | 521 (Milwaukee 281, DeWalt 240) | "milwaukee m18" and "dewalt 20v max", 6 pages each and 3 product calls | barcode or model number only: one line holds many tools |

- **What to expect.** On names rebuilt from the sitemap, 44 of the 101 bags and 76 of the 420 bulbs in scope have all three keys: most bag names state no closure, and most of Fleet Farm's GE bulb names give the LED's own watts rather than the "60 W equivalent". Those products pair only by barcode or model number until a later version reads more. Power tools pair by model number, which Home Depot's search gives for every product.
- **The data API.** 88 of the free plan's 250 calls a month are used in December. A first run of all three costs at most 41 calls (28 search pages and 13 product calls at the caps); batteries take 44 a run. Run weekly, the four categories would need about 360 calls a month: more than the free plan, so either run the new ones less often or move to a paid plan, which the $0 data budget in `REQUIREMENTS.md` rules out today. Two runs started within an hour of each other share the plan's 50 calls an hour.
- **Fleet Farm.** Each run reads at most 250 product pages, one every 5 seconds, so a light bulb or power tool run reads the rest in its next run. The sitemap is read once a week for all four categories.

**4 December 2026: the second run on real prices, the normalizer's gaps filled, and the pairs reviewed.** Run 2 was started from the command line at 09:51 and took 18 minutes:

- **Fleet Farm:** 151 requests (robots.txt and the 150 product pages; the sitemap read on 3 December was used again), one every 5 seconds, none refused, none failed. None of its 127 prices moved since 3 December.
- **Home Depot:** 44 SerpApi calls (19 search pages, 25 product calls), all answered for store 4928: 449 products, 151 of them batteries we compare. 9 prices moved since 3 December (6 up, 3 down), 3 of them on batteries we compare. 102 of the 151 still wait for their product call, at 25 a run.
- **Normalizer version 6** reads the names Fleet Farm's titles use: CR1216; the silver oxide watch cells 364, 377, 379, 389 and 392 (as SR621, SR626, SR521, SR1130 and SR41); DL123A (a CR123A); MN 21/23 (a 23A); a C, D or N with a maker or a voltage before "batteries"; Energizer models E96, E90 and L522; Duracell Rechargeable as a NiMH line; and four more brands. 138 of Fleet Farm's 140 batteries now have every attribute (123 before). The two left are pages with no product data whose titles name no chemistry: nothing is guessed. Fleet Farm's 150 titles are in the golden file.
- **Matching:** 624 pairs. 131 waited for a person: 96 the rules could not settle (the adjudicator is not connected, so it spent nothing) and 35 with an assumed pack count. One pair the review would have approved as the same item was settled by the run: a product call gave Home Depot's barcode, and it is Fleet Farm's.

**The review is Claude's, at the owner's request** ("review the pairs"). Each of the 130 decided pairs carries a note saying so, with the reason; any of them can be decided again on the Matches page. 1 pair waits for a person.

- **Approved, 83:** 2 as the same item, 68 as the same line in another pack size or under another model number, 13 as comparable products of another brand (their assumed single cell checked first).
- **Same item only where an identifier proves it.** Home Depot gives some Duracell coin cells' barcodes as their model number, less the check digit, and two of them are Fleet Farm's barcodes. Two packs of one line under different model numbers are approved as another pack size, never as the same item: an approved same-item pair counts as certain and can move a price.
- **Rayovac:** every pack either retailer titles High Energy carries a model of the 813, 814, 815, 824 or A1604 series, and every Fusion model ends `FUS`. Fleet Farm's plainly titled Rayovac packs carry High Energy models, so they are paired with Home Depot's High Energy packs and not with Fusion (11 rejected). Three Fleet Farm pages with no product data are taken as High Energy too: Fleet Farm lists no Fusion.
- **Energizer coin cells:** Home Depot sells the plain 2032, 2025 and 2016 packs (`…BP…`) beside ones with Ultimate Child Shield (`…VBP…`, $1 to $2 dearer, as found on 26 November). Fleet Farm's are the plain ones: 11 rejected.
- **Pack counts read wrongly, 22 rejected until they read right.** 4 Fleet Farm pages (Energizer MAX C, D and 9V, Ultimate Lithium AAA) sell several pack sizes under one title at a price range and were read as single cells (19 pairs). Fleet Farm's Duracell DL123A is a 2-pack read as one cell: its barcode is Duracell's DL123AB2PK (3 pairs). A pair rejected for this comes back for review on its own once the pack count changes.
- **Not shown to be the same line, 3 rejected:** Fleet Farm's ACDelco 12-packs (98xxx models, no line named) and Home Depot's ACDelco packs (AC models).
- **Waiting:** Fleet Farm's Energizer 2450 1-pack against Home Depot's 2-pack `E302293600`, a new listing whose model number does not say whether it is the plain or the shielded cell. Its product call, due in a later run, will say.

Run 2 was then compared again without a call (`npm run pipeline:recompare -- 2`). Costs are still simulated.

| Run 2 | As collected | After the review |
|---|---|---|
| Compared with Home Depot | 44 of 140 (31%), 30 the same item | 63 of 140 (45%), 32 the same item |
| Cheaper / dearer | 25 / 19 | 40 / 22, and 1 level |
| Price index | 92.6; 88.1 on the same item | 90.4; 88.0 on the same item |
| Match | 9 cuts, 18 rises, 113 holds: +$278.89 a week | 9 cuts, 20 rises, 111 holds: +$326.71 a week |
| Beat by 5% | 9 cuts, 16 rises, 115 holds: +$153.50 a week | 9 cuts, 18 rises, 113 holds: +$195.02 a week |

The 2 more rises under each strategy rest on the 2 pairs approved as the same item.

What the review suggests for the code, not done yet: read a pack count from a maker's model number where the title gives none (`E93BP-2`, `DL1232PK`), and give a page priced as a range no single pack count; read Home Depot's Duracell model numbers as barcodes, so rule R1 finds the same item; read Rayovac's line from its model series. Each would settle pairs a person now decides. Exit criterion 3 (a person's audit of the matches) stays open: these decisions are Claude's.

**3–4 December 2026: Fleet Farm in Lowe's seat (decision 21), and the first run on real prices on both sides.** A fresh database (`data/pricing.db`) holds Fleet Farm as ours and Home Depot store 4928 (East Appleton, WI). Its run 1, started from the command line on the evening of 3 December, took 22 minutes:

- **Fleet Farm:** 182 requests (robots.txt, the sitemap's index and 30 files, 150 product pages), one every 6 seconds, none refused, none failed. 150 products: 127 with a price, 4 sold in several variants at a price range, 19 whose pages carry no product data (not sold online). 140 are batteries we compare; 123 of them have every attribute, so the normalize step ends "Done, with gaps" (watch-battery codes, a size such as N or AAAA beside a brand, and rechargeable cells whose chemistry the name does not state stay incomplete: nothing is guessed).
- **Home Depot:** 44 SerpApi calls (19 search pages, 25 product calls), every one answered for store 4928: 447 products, 149 of them batteries we compare. 422 product calls wait for later runs, at 25 a run.
- **Matching:** 601 pairs: 31 the same item, 167 another pack size, 308 a comparable product of another brand, all accepted by rule, and 95 the rules could not settle, which wait for a person since the adjudicator is not connected. 34 more wait because a pack count was assumed or the normalizer saw a conflict.
- **Compared:** 42 of our 140 products are compared with Home Depot (30%), 28 with the same item. We are cheaper on 23 and dearer on 19. The price index is **93.2**, and **88.4 on the same-item rows alone**: Fleet Farm's online prices sit below Home Depot's in-store prices in Appleton.
- **Recommended** (costs still simulated): under Match, 9 cuts, 17 rises and 114 holds, for a simulated weekly margin of +$272.99; under Beat by 5%, 9 cuts, 15 rises and 116 holds, +$152.50. 67 holds under each rest on a match that is not the same item.

Exit criterion 3 (a person's audit of the matches) is still open: 129 pairs waited for review after run 1 (reviewed after run 2, above), and the golden set has not been drawn in this database. The rest of this section describes the database of 22 November to 3 December, with made-up Lowe's prices, now kept in `data/archive/`.

Build steps P0.1 (foundation), P0.2 (dashboard and job runner), P0.3 (collecting Home Depot prices), P0.4 (importing the Lowe's price sheet), P0.5 (normalizing products), P0.6 (matching products), P0.7 (costs, comparing prices, recommending changes) and P0.8 (a second run, and hardening) are built: that is every step of Phase 0. The dashboard has all seven pages, a pipeline run can be started, watched and cancelled, the Products page lists what was collected from both retailers, and each run has a page that shows what its jobs did. The first real Home Depot run (24 November 2026) made 45 calls, all answered for store 6891, and wrote 455 products and 480 price observations.

P0.4 was checked with a made-up Lowe's sheet (`data/simulated/`), not a real one. Until real Lowe's prices are entered, every Lowe's product in the dashboard is labelled "Simulated", and nothing computed from them says anything about Lowe's real prices.

Of the 461 Home Depot products collected so far, normalizing keeps 156 as consumer batteries to compare and sets 305 aside (chargers, sealed lead-acid batteries, packs made for one device). Of the 156, 155 have a known size, chemistry and pack count (151 before the product calls of run 4).

P0.6 (matching and review) is built. On 26 November 2026 the Match step paired the 77 made-up Lowe's products with the 461 Home Depot products: 463 pairs, of which the rules settled 41 as the same item, 191 as the same product in another pack size and 196 as a comparable product of another brand. The other 35 waited for review, because the rules could not settle them and the adjudicator is not connected. Matching again changes no row. These numbers show how the matching behaves on made-up Lowe's rows; they say nothing about real Lowe's products.

The golden set was then labelled and the pairs reviewed by Claude (the AI assistant), at the owner's request, on the same day. No person did either. Claude read every listing title and wrote down brand, line, size and pack count for each before comparing with what the rules had proposed. A second look the same day compared model numbers and prices as well, and corrected one kind of mistake (last point below). The numbers here are the corrected ones.

- **Golden set:** 40 products and 2,246 candidate pairs, labelled 23 same item, 78 another pack size, 39 near misses and 2,106 neither.
- **Rules against those labels:** every pair the rules accepted carries the same label, so precision is 100% for both types (15 of 15 and 58 of 58) and no pair was wrongly accepted as the same item. The rules alone find 15 of the 23 same-item pairs (65%) and 58 of the 78 other-pack pairs (74%). All 28 misses are coin and specialty cells whose titles name no product line; the rules leave those to the adjudicator or a person.
- **Review:** the 232 pairs accepted by rule were all approved. Of the 35 waiting pairs, 8 were approved as the same item, 20 as another pack size, and 7 were rejected. Each carries a note saying Claude decided it. Nothing waits for review. 68 of the 77 Lowe's products now have a same-item or other-pack match, 6 have only comparable products of another brand, and 3 (A76, AAAA and N cells) have none: Home Depot's results hold no battery of those sizes.
- **What the second look corrected:** Home Depot lists two Energizer lithium coin lines under titles that read alike: the standard one (model `2032BP-…`) and the dearer Ultimate line (`2032VBP-…`, $1 more for a 2-pack). Reading titles alone, Claude had called 7 such pairs the same product. Those 7 decisions are now rejections, and 8 golden labels are now near misses. One Home Depot product has no brand recorded and is very likely an Energizer; the rules had offered it as a comparable "of another brand" for two of our products. A product with no known brand is no longer offered as a comparable (rule version 2), which retired those 2 pairs and left 194 comparable ones.
- **What else the second look fixed:** the line dictionary read Energizer MAX Plus as MAX, which would have matched a premium line with a standard one as the same product. MAX Plus is now a line of its own (normalizer version 3); no collected title names it, so no stored result changed. The review card showed the rule's estimate beside a person's decision, so a pair the rules could not settle read "Approved, 0% sure"; a decided pair now shows no estimate. The golden-set page shows model numbers. The adjudicator is told to compare them, and its answer "comparable" for two products of one brand now goes to a person as not settled.

This is a consistency check, not the independent check the design asks for: the Lowe's rows are made up, and the labels come from the same assistant that wrote the rules. The coin-cell mistake shows the limit: it was in the labels and in the decisions alike, so the scores read 100% with it in place. `npm run golden:evaluate` words its audit line as "a person agreed"; for these decisions read "Claude agreed". Both halves of the golden set have been looked at, so neither is unseen any more. Label and review again once real Lowe's products are in.

The adjudicator is not connected, by decision. With 77 products the unsettled pairs were few enough to decide by hand, and a decision is kept across runs. Connecting it needs the Claude API client installed, an API key and paid calls. Decide again when the real Lowe's sheet shows how many pairs the rules leave open.

P0.7 (costs, compare, recommend) is built. On 27 November 2026 run 3 was compared again with `npm run pipeline:recompare -- 3`, which made no call. **Every number below rests on the 77 made-up Lowe's products and on simulated costs. It shows how the rules behave and says nothing about real Lowe's prices or margins.**

- **Compared:** 65 of the 77 products are compared with Home Depot: 47 with the same item and 18 with the same product in another pack size, priced for our pack size. 9 more are shown without being counted (6 have only a comparable product of another brand, 3 a pack more than twice or less than half ours). 3 have no match.
- **Position:** we are cheaper on 23, within 1% on 12 and dearer on 30. The price index, our prices as a share of theirs, is 101.3, and 100.0 on the 47 same-item rows alone.
- **Match:** 25 cuts, 26 rises and 26 holds, for a simulated weekly margin of +$20.84 (rises +$430.11, cuts −$409.27).
- **Beat by 5%:** 42 cuts, 20 rises and 15 holds, for a simulated weekly margin of −$676.15 (rises +$258.44, cuts −$934.59).
- **Under both:** 3 prices stood below their 15% margin floor and are raised to it. 17 of the changes rest on a match with another pack size; each is marked, and every figure on the Compare page is shown beside its same-item figure.

Not built in this step: the category benchmark the design describes, what the adjudicator has spent on the Settings page, and approving or rejecting a recommendation.

P0.8 (a second run, and hardening) is built. On 27 November 2026 run 4 collected prices again. It is the second run to succeed, and the first to do every step for real in one go, from collecting to recommending. Of the runs before it, run 1 (24 November) collected Home Depot only, before the later steps were built; run 2 (25 November), started by mistake during testing, read Home Depot's search again and failed at its product calls, and its search prices were kept; run 3 collected nothing. So run 4 came three days after the first run and two days after the last search, not the week the plan asks for, and it was Black Friday; the owner asked for it then. **The Home Depot side of run 4 is real. The Lowe's side is a third made-up date, added to the simulated sheet for this run, so every comparison and recommendation figure below still rests on made-up Lowe's prices and simulated costs.**

- **Collected:** 44 calls (19 search pages and 25 product calls), all answered for store 6891: 452 products seen and 477 price readings added. Every response was archived as a new file. SerpApi counts 134 of the month's 250 calls left.
- **Exit criterion 6 is met:** the run added prices (77 for Lowe's, 477 for Home Depot) to the 77 and 461 products already on file. No product and no reading was recorded twice, and no new product appeared. The 7 rejected pairs and the 260 approved ones were not touched, and nothing waits for review.
- **Home Depot between 25 and 27 November** (the search of run 2 beside the search of run 4): 20 of the 452 prices moved, 15 down and 5 up; 7 of the 20 belong to compared products. The search showed 6 promotions on both days. One compared product that had a price now hides it; a hidden price is recorded as hidden and is never compared.
- **Delisting:** 9 products were missing from this search, 6 of them compared products. None is marked delisted yet: that takes two complete searches in a row, so the next run decides. The rule was exercised on a throwaway copy of the database, with saved responses from which 3 products had been removed: after the second such search the 3 were marked, kept their pairs and left the comparison.
- **Product calls:** 50 of the 156 compared Home Depot products have had theirs. Of the other 106, 100 wait their turn at 25 a run, and 6 were missing from this search, so none is planned for them.
- **Run 4 compared:** 65 of the 77 products are compared (47 with the same item, 18 with another pack size), 9 are shown without being counted and 3 have no match. We are cheaper on 24, within 1% on 10 and dearer on 31. The price index is 99.2, and 98.2 on the same-item rows alone.
- **Run 4 recommended, as first worked out** (the two rule changes described further down replaced these figures): under Match, 25 cuts, 28 rises and 24 holds, for a simulated weekly margin of +$138.80. Under Beat by 5%, 39 cuts, 22 rises and 16 holds, for −$499.52. Under both, 6 prices stood below their margin floor and are raised to it (3 in run 3): the 3 new ones are made-up promotion prices that began on 27 November.

What the second run exposed, and what was changed:

- **"Unbranded" is not a brand.** Two Home Depot product pages gave the brand as "Unbranded". It was stored as a brand of that name, which made each product another brand's than every named one, and two comparable pairs that had been retired came back. A brand field that says "Unbranded" is now read as no brand (normalizer version 4). Run 4 was then normalized, matched and compared again without a call: the 2 pairs are retired again, and no position and no recommendation changed. One of the two products is the one the second look at P0.6 called very likely an Energizer. Its barcode, now on file, starts as all 16 Energizer barcodes on file do. That makes it likelier and proves nothing: the start of a barcode names the maker that registered it, and 4 HDX products carry Duracell's. The product stays unpaired until a person says what it is.
- **The run page named only some of its figures.** 12 were printed as raw keys, 11 of them on the page of run 4, such as `tasks_done` and `parse_yield_bps`. Each has a name now, the share of products that could be read is shown as a percentage, and a test fails when a run reports a figure the page has no name for.
- **A delisted product did not say so on its own panel.** Only its row in the product list did. The panel now says that it is no longer listed and no longer compared.
- **The Pipeline page said Compare and Recommend were placeholders.** They have been real since P0.7. The line now says what each step does and what is simulated.
- **A step's time counted the wait before a job done again later.** After `npm run pipeline:renormalize`, the Collect step of run 4 read "5h 23m". A step now shows the time its jobs took, added up, without the waits between them. One wait is still counted: a job that was interrupted (the worker stopped, or the laptop slept) and taken up again is timed from its first start.

One note from P0.7 is settled: a response identical to one already archived adds no price reading. Each of the 44 responses of run 4 was a new file, because every answer carries its own search number and time. Identical answers come back only when the same request is repeated inside the provider's one-hour cache, and then they are the same reading.

After P0.8, on 27 November 2026, two recommendation rules were tightened. **Both are Claude's decisions.** Claude (the AI assistant) had recommended them in its reports on P0.7 and P0.8, and made them when the owner said to do the next steps. The owner did not confirm either one by name, and the first narrows decision #15 of `REQUIREMENTS.md`, which she confirmed on 23 November. On 28 November she asked whether the rules should go back and left the choice to Claude, which kept both. Each is one setting of the strategies; "Changing a strategy" below says how to put it back.

- **Only a same-item match moves a price.** A match with another pack size is still compared, shown and counted on the Compare page, and it no longer moves a price of ours. A larger pack costs less a cell, about 12% for each doubling at Home Depot. That is about as much as the largest change allowed in one run, so a change resting on another pack size could not be told from the difference between pack sizes.
- **A competitor price in doubt holds ours.** A price is in doubt when it stands apart from the one other pack size near it and the listing does not show its stock. One nearby pack size cannot say which of the two prices is the odd one, and a listing that hides its stock may not be on sale. Either doubt alone still only marks the row.

Run 4 was then compared again with `npm run pipeline:recompare -- 4`, which made no call. **Every figure rests on made-up Lowe's prices and simulated costs.**

| Run 4 | Before | After |
|---|---|---|
| Match | 25 cuts, 28 rises, 24 holds: +$138.80 a week | 13 cuts, 23 rises, 41 holds: +$238.21 a week |
| Beat by 5% | 39 cuts, 22 rises, 16 holds: −$499.52 a week | 26 cuts, 18 rises, 33 holds: −$318.93 a week |

- **Other pack sizes:** under each strategy 17 changes had rested on a match with another pack size. 16 of them are holds now. The 17th is a price below its margin floor, which is raised to the floor whatever its match.
- **A price in doubt:** one price holds for it under both strategies, the Energizer Ultimate Lithium AAA 8-pack (made-up price $23.98 against $15.99 at Home Depot, whose 4-pack costs $14.87). It had been cut to $20.39, the largest cut allowed.
- **Holds by setting:** 26 products hold because their only match is another pack size (20) or a comparable product of another brand (6). The page says so beside each strategy and on each row.
- **Unchanged:** the 6 floor corrections, and every row and figure of the Compare page.
- **Run 3** was not compared again. Its recommendations keep the strategy versions they were worked out under, which the Recommendations page marks "Version no longer in use".

Still open after the last build step:

- **No real Lowe's price has been entered.** What exit criteria 2, 4, 5 and 6 show, they show with made-up Lowe's rows and simulated costs.
- **Exit criterion 3 stays open.** It asks for a person's audit of the matches. The audit so far is Claude's, on made-up rows.
- **Exit criterion 1 was met in the browser tests, not on real data.** Every real run was started from the command line. Starting a run with the dashboard button and watching every step is what the browser tests do, against saved responses.
- **Run 4 came three days after the first run, not a week.** Delisting has not happened on real data yet.
- **The two rule changes above are to be looked at again with real Lowe's prices.** If too few real products turn out to have a same-item match, the next step is to correct for pack size, or to act on another pack size only where the difference between pack sizes cannot explain the move. It is not to go back to the uncorrected rule.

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
