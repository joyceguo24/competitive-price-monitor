# Simulated Lowe's data

`lowes-batteries-simulated.csv` is **made-up data for building and testing the import path**. It is not a record of anything Lowe's sells or charges. Nothing in it was read from lowes.com.

Written 2026-11-24. Same columns as `data/lowes-batteries-template.csv`.

## What is real and what is not

| Column | Source |
|---|---|
| `title`, `brand` | Real battery product lines (Energizer, Duracell, Rayovac). Titles are written by hand in a retailer style. Whether Lowe's stocks each one is **not checked**. |
| `model_number` | 16 rows reuse the model number of the same product in the saved Home Depot responses (`spike/fixtures/serpapi/`). 29 rows are manufacturer model numbers from memory, **not verified**. 32 rows are blank, which is what hand entry will often look like. |
| `upc` | One row (Energizer MAX AA 36-pack), from the saved Home Depot product response. Blank elsewhere. |
| `price`, `was_price`, `in_stock` | **Invented.** For the 24 products also in the Home Depot responses, the price is set near the Home Depot price (some equal, some higher, some lower). 7 rows are on sale, 4 are out of stock. |
| `item_number`, `store_number`, `product_url` | **Fake on purpose.** Every item number starts with `SIM-`, the store is `SIM-0000`, and links use the reserved `.invalid` domain so they cannot open a real page. |

## Mix

77 rows: AA 21, AAA 17, C 7, D 7, 9V 9, coin and button 11, specialty (123, A23, AAAA, N) 5.

The mix is chosen to exercise matching: same product and pack as Home Depot, same line in a different pack size, same size from a different brand, and products Home Depot's saved responses do not contain.

## Rules

- Never put this file in `data/import/lowes/`. That folder is for prices Joyce read herself.
- Any row whose item number starts with `SIM-` is simulated. The importer must mark it so, and the dashboard must label any result that includes it.
- Results computed from this file say nothing about Lowe's real prices.
