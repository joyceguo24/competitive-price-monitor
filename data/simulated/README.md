# Simulated Lowe's data

`lowes-batteries-simulated.csv` is **made-up data for building and testing the import path**. It is not a record of anything Lowe's sells or charges. Nothing in it was read from lowes.com.

Written 2026-11-24; a second, earlier week added 2026-11-25; a third date, 2026-11-27, added that day for the second Home Depot collection. Same columns as `data/lowes-batteries-template.csv`.

## What is real and what is not

| Column | Source |
|---|---|
| `title`, `brand` | Real battery product lines (Energizer, Duracell, Rayovac). Titles are written by hand in a retailer style. Whether Lowe's stocks each one is **not checked**. |
| `model_number` | 16 rows reuse the model number of the same product in the saved Home Depot responses (`spike/fixtures/serpapi/`). 29 rows are manufacturer model numbers from memory, **not verified**. 32 rows are blank, which is what hand entry will often look like. |
| `upc` | One row (Energizer MAX AA 36-pack), from the saved Home Depot product response. Blank elsewhere. |
| `price`, `was_price`, `in_stock` | **Invented.** For the 24 products also in the Home Depot responses, the price is set near the Home Depot price (some equal, some higher, some lower). On 2026-11-24, 7 rows are on sale and 4 are out of stock; on 2026-11-27, 10 and 4. |
| `item_number`, `store_number`, `product_url` | **Fake on purpose.** Every item number starts with `SIM-`, the store is `SIM-0000`, and links use the reserved `.invalid` domain so they cannot open a real page. |

## Mix

231 rows: the same 77 products on three dates, 2026-11-17, 2026-11-24 and 2026-11-27.

The first date is derived from the second, and is just as invented: the 7 products on sale on the second date are at their full price, 8 products are $0.50 cheaper, 7 are $1.00 dearer, and all are in stock.

The third date is derived from the second in the same way, and is just as invented. It was added for the second Home Depot collection, which was made three days after the first and not a week after: a price is compared only with a competitor price read within 72 hours of it, so without a new date nothing would have been compared. 59 of the 77 rows repeat the row of 24 November. The other 18:

| Change | Items |
|---|---|
| A promotion ends: back to the full price (3) | SIM-0009, SIM-0035, SIM-0067 |
| A promotion begins, $2.00 to $4.00 off (6) | SIM-0005, SIM-0012, SIM-0026, SIM-0031, SIM-0046, SIM-0062 |
| $0.50 dearer (2) | SIM-0019, SIM-0040 |
| $1.00 cheaper (3) | SIM-0017, SIM-0056, SIM-0074 |
| Back in stock (2) | SIM-0006, SIM-0065 |
| Newly out of stock (2) | SIM-0021, SIM-0057 |

4 promotions go on unchanged (SIM-0001, SIM-0014, SIM-0022, SIM-0050) and 2 products stay out of stock (SIM-0029, SIM-0045). Over the three dates, 0, 7 and 10 rows are on sale, and 0, 4 and 4 are out of stock.

No price moves by half or more from one date to the next (the largest move is 20%), so none is flagged for confirmation.

The 77 products: AA 21, AAA 17, C 7, D 7, 9V 9, coin and button 11, specialty (123, A23, AAAA, N) 5.

The mix is chosen to exercise matching: same product and pack as Home Depot, same line in a different pack size, same size from a different brand, and products Home Depot's saved responses do not contain.

## Rules

- Never put this file in `data/import/lowes/`. That folder is for prices Joyce read herself.
- Any row whose item number starts with `SIM-` is simulated. The importer must mark it so, and the dashboard must label any result that includes it.
- Results computed from this file say nothing about Lowe's real prices.

## Simulated costs

`costs.batteries.csv` is written here by the cost step of a run. It is **made up as well**: no real cost or sales volume is on file for any product.

| Column | Source |
|---|---|
| `item_number`, `title` | The product the line belongs to. |
| `basis_price` | The first price the product ever had. |
| `unit_cost` | **Invented.** The basis price less a margin drawn at random within a range for the product's tier (18% to 45%). |
| `weekly_units` | **Invented.** Drawn at random, fewer for premium products and for larger packs. |
| `seed`, `generated_at` | The seed the line was drawn with (`SIMULATION_SEED`) and when. The same seed and item number always give the same line. |

The file is read on every run and belongs to the local database, so it is not committed. A cost or volume changed by hand in it is used from the next run on, or from `npm run pipeline:recompare`. Margins, margin floors and weekly figures worked out from it are illustrative only.
