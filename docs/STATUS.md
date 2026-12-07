# Status log

Dated notes on each build step and each real run, newest first. Moved here from the README on 7 December 2026.

**4 December 2026, evening: three more categories, ready to collect.** The owner asked for "all three, trash bags, light bulbs, and power tools", chosen from what Fleet Farm's sitemap and Home Depot both carry. Each is a root category with a profile of its own (see "Categories" in the README). Nothing has been collected for them yet: a first run of each reads Fleet Farm's pages and spends Home Depot data API calls, and waits for the owner's word.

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
