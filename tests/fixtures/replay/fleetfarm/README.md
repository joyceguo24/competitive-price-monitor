# Saved Fleet Farm pages for the tests

The collection and parsing steps for a site read directly (decision 21) run against these files instead of the network. `manifest.json` names, for each address, the file that answers it and the HTTP status it came with; an address it does not name does not exist.

- `robots.txt`: Fleet Farm's file as read on 4 December 2026, unchanged.
- `sitemap.xml`: the real sitemap index, cut from 30 files to the first two.
- `sitemap-0.xml`: the first six entries of the real first file (the home page, brands, stores): none is a product page.
- `sitemap-1.xml`: thirteen entries copied unchanged from the real files: eight batteries, and five pages a battery filter must pass by (lights, a fence energizer, a charger, a car battery, a shirt).
- `page-*.html`: real product pages of 4 December 2026, cut down to what the parser reads: the title, the canonical link, the Open Graph tags and every JSON-LD block, each in its original text. A real page is about 900 KB; most of it is markup the parser never reads.
  - `page-energizer-max-aa-16.html` gives two barcodes; `page-energizer-max-c.html` sells several variants at a low and a high price; `page-eveready-9v-1.html` names a product and carries no product data at all.
  - `page-gone.html` is the page Fleet Farm serves, with HTTP 404, for a product address that does not exist. The manifest answers the Duracell D 8-pack with it.

Prices are from the day the pages were read. Never point a real database at this folder.
