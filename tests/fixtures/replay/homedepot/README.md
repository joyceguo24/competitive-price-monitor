# Saved Home Depot responses for the browser tests

The browser tests run the real collection and parsing steps against these files instead of the network. `ACQUIRE_REPLAY_DIR` names the folder above this one; each retailer answers from the folder named by its slug.

- `search-batteries-page-1.json`: three products taken unchanged from a real store 6891 search response saved by the feasibility spike, presented as a complete one-page result.
- `product-100232088.json`: a real product response, unchanged.
- The other `product-*.json` files are not real product responses. Each repeats the fields of its search listing in the product-response shape, so every listed product has a product call to answer. They carry no barcode.

Prices here are from the day the spike ran. Never point a real database at this folder.
