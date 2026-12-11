# Browser COD acceptance

Initial harness run failed at login because the synthetic address used an invalid email domain; the test-only account was corrected and the successful run is recorded below. No production account or data was used.

- PASS Customer login
- PASS Catalog, product variant, add to cart
- PASS Cart quantity update
- PASS Price and stock warnings, explicit price confirmation
- PASS Address add/edit and first-address default
- PASS Checkout preview, COD order confirmation
- PASS My Orders, snapshot detail, reload
- PASS PostgreSQL order, address, stock and payment verification
- PASS Tablet/mobile order-list horizontal overflow check
- PASS Admin login
- PASS Admin COD collection UI
- PASS COD event, audit and no extra stock decrement

Unlisted acceptance scenarios were not exercised. Synthetic data, isolated PostgreSQL; no real provider.
