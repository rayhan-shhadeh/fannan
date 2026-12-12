# FANNAN commerce contract

Version 0.1.0. Phase 5 Increment A implements the authenticated cart. The remaining increments depend on the decisions below. Paths are relative to `/api/v1`.

## Approved scope

- Use the authenticated customer identity as buyer. An artist with customer capability can buy. Guest checkout and anonymous orders are disabled.
- Only eligible published physical artwork can enter the purchase flow. Catalog publication and discovery rules for digital artwork continue to apply.
- PostgreSQL owns stock. Cart writes never reserve inventory. Checkout must revalidate price, seller and product eligibility, stock, currency, and any agreement before committing.
- Persist exact decimal money. Return integer minor units with currency. This release uses USD cents. The API determines prices, totals and discounts.
- Cash on Delivery is the sole payment method. Order placement, delivery and verified cash collection are separate facts.
- Negotiation is structured and opt-in per listing. An accepted agreement locks its price through the documented purchase window. Artist thresholds are private.
- Shipping uses a provider-neutral boundary. Only a verified delivery event can record delivery. A delivery event alone cannot record collection.

## Increment A HTTP contract

| Method and path | Request | Success |
| --- | --- | --- |
| `GET /cart` | Authenticated customer | 200, cart |
| `POST /cart/items` | `{productId, quantity}` | 201, cart. Adding the same listing merges its quantity. |
| `PATCH /cart/items/{itemId}` | `{quantity}` | 200, cart. Sets the line quantity. |
| `DELETE /cart/items/{itemId}` | Item ID | 200, cart |
| `DELETE /cart` | No body | 200, empty cart |
| `POST /cart/validate` | No payload required | 200, `{cart, warnings}`. Read-only. |

All routes require a bearer session and customer capability. Mutations require a quoted integer `If-Match` and an `Idempotency-Key`. A new cart has version 1 and a stable opaque ID. Its first successful mutation persists it. Versions track cart edits. Price and stock refresh against current catalog data independently of the cart version. A cart is a single aggregate.

A cart returns `{id, items, subtotal, discounts, total, currency, version}`. Items return `{itemId, productId, quantity, unitPrice}`. Money fields return `{amount, currency}`. Discounts are zero in this increment. Cart pricing uses the current public catalog price for eligible products. An ineligible line remains removable and shows its previously recorded unit price. Unavailable and insufficient-stock lines are excluded from totals and flagged by validation. Validation also flags differences from the price last observed when adding or updating a line. Warnings are `{itemId, code}` with `PRODUCT_UNAVAILABLE`, `INSUFFICIENT_STOCK` or `PRICE_CHANGED`.

A cart line accepts an integer quantity from 1 to 1,000,000, matching the existing inventory bound. A unique listing requires exactly one. Ineligible listings and other customers’ item IDs return 404. Inadequate stock returns 409, invalid unique quantities return 422, stale versions return `409 VERSION_CONFLICT`, and reusing a key on the same operation for different input returns `409 IDEMPOTENCY_KEY_REUSED`. Successful retries return their original result. A PostgreSQL transaction serializes mutations for the same customer and commits the replay record atomically with the change.

The authenticated-only flow uses one persistent active cart per user. Section 6.8’s merge route serves the guest-cart path. No guest cart or merge route is exposed. Offer-aware line pricing and durable cart event delivery remain follow-on work. The catalog and cart API use existing shared error handling and request correlation.

## Pre-implementation gate for remaining commerce

| Decision to approve | Evidence and impact | Recommended MVP |
| --- | --- | --- |
| **Offers** — Confirm round cap, expiry, reopening, agreement quantity and price policy. | 3.17 §§11, 13–17 and 43 recommend three rounds, 72-hour initial offers, 48-hour counters and a 24-hour agreement. 4.4 and 4.5 default to five rounds and illustrate lifetime buyer/product uniqueness where the prose and 6.12 specify one active offer. 3.17 leaves above-list offers and private minimum policy open. Acceptance changes available stock. | Three rounds with those windows. Preserve history with a partial unique constraint on active negotiations per buyer and artwork, and one active accepted agreement per artwork. Allow a new negotiation after a terminal result. Reserve exactly one unit at acceptance, disallow above-list offers and use a platform-defined private floor with no artist override. Confirm that a third-round counter can be accepted or rejected by the artist but cannot be countered. Omit free-text notes. |
| **Checkout and seller grouping** — Decide multi-artist checkout and COD order states. | 3.3 OQ-US-01 leaves seller grouping open. 4.3 permits multiple sellers per order, while 5.11 leaves shipment aggregation open. 4.7 describes payment-pending and seller confirmation; 6.9 places paid before processing. 5.11 explicitly allows pending COD to dispatch. | Keep mixed-artist carts. For the first release, require one seller per checkout and one parcel per order. Confirm the initial order state and whether explicit seller confirmation is required. Permit dispatch with COD pending, then record delivery separately from collection. |
| **Stock lifecycle** — Decide reservation, cancellation cutoff, and restock ownership. | 4.7 ties offer acceptance to reservation and illustrates decrementing total quantity at checkout. The current catalog requires unique inventory total to stay at one and allows artists to set available stock. 6.9 allows cancellation before fulfillment, while 5.11 allows provider-confirmed cancellation. The stock writer must account for reservations and completed sales to prevent restoring sold units. | Preserve catalog supply total, track holds and sold units durably, and release each hold exactly once. Allow buyer cancellation before dispatch. For shipping already submitted, require carrier cancellation confirmation before releasing stock. Treat dispatched parcels as a separately reviewed return flow. |
| **Delivery eligibility and privacy** — Approve coverage, currency and rates, COD limits, recipient fields, and quote validity. | 3.12 requires address, contact, and shipping eligibility. 4.2 and 4.4 list shipping address fields. 5.11 leaves actual zones/rates, package data, correction and privacy policy open. The client needs one stable contract for address selection, quote and checkout. | Start with a named local zone allow-list, configured USD rates and COD ceilings. Use an owned address and snapshot recipient name, phone and destination, with postal requirements defined per zone. Bind a short-lived quote to the address version and cart contents. Approve the zone/rate table, TTL and recipient data retention before enabling checkout. |
| **COD payment** — Choose canonical statuses, collection evidence, actors and exceptions. | 4.4 uses `pending/succeeded/failed`. 5.10 uses `PENDING/PAID` and calls for authorized COD collection or refusal. 6.10 uses `requires_action/authorized/captured`. 5.10 §32 leaves geography, value limits, evidence, refusal and permissions open. | Expose `pending_collection` and `collected`. Accept collection only from a verified carrier event or finance staff with scoped permission and documented evidence. Require the full order amount. Track refusal, shortages and mismatches in an audited exception workflow for reconciliation. |
| **Shipping and fulfillment** — Approve dispatch/update authorities, evidence and failure transitions. | 6.11 lists carrier callbacks and fulfillment actors. 5.11 requires provider authorization, event identity, explicit state aggregation and a cancellation/return policy. The repo has no approved carrier or operational event contract. | Use scoped fulfillment permissions plus signed carrier events. Deduplicate by provider and event ID, and prevent older events from regressing state. Secure test fixtures separately. Start production with a confirmed provider, coverage, rate table, webhook authentication, processing rules and reconciliation procedure. |

### Deferred endpoint inventory

- Offers per 6.12 use `POST /products/{id}/offers`, `GET /offers`, `GET /offers/{id}`, and the counter, accept, reject and expire commands.
- Checkout and orders per 6.9 use `POST /checkout/quote`, `POST /checkout`, `GET /orders`, and `GET /orders/{id}`, with scoped artist and order lifecycle endpoints after policy approval. The authority-approved authenticated flow derives the buyer from the principal and excludes the guest session fields.
- Payment reads and authorized COD event commands depend on the policy above. The explicit Phase 5 decision excludes payment intent and online payment webhook routes from 6.10.
- Shipping per 6.11 uses shipping methods/quotes, order shipments, label and tracking routes, and verified carrier events. Field-level DTOs and OpenAPI for these operations await the corresponding policy.

### Proposed lifecycle diagrams for approval

The diagrams show the recommended MVP transitions. Labels remain provisional until the gates are approved.

```mermaid
stateDiagram-v2
    state "Order" as Order {
        [*] --> Placed
        Placed --> Fulfilling
        Placed --> OrderCancelled
        Fulfilling --> Shipped
        Fulfilling --> OrderCancelled
        Shipped --> OrderDelivered
    }
    state "COD payment" as COD {
        [*] --> PendingCollection
        PendingCollection --> Collected: verified collection
        PendingCollection --> CollectionException: refusal or discrepancy
        PendingCollection --> ObligationCancelled: eligible order cancelled
    }
    state "Shipment" as Shipment {
        [*] --> ShipmentRequested
        ShipmentRequested --> ShipmentCreated
        ShipmentRequested --> SubmissionReview
        ShipmentCreated --> InTransit
        ShipmentCreated --> ShipmentCancelled: confirmed cancellation
        InTransit --> Delivered: verified delivery
        InTransit --> DeliveryException
    }
    state "Offer and agreement" as Negotiation {
        [*] --> Proposed
        Proposed --> Countered
        Proposed --> Rejected
        Proposed --> OfferExpired
        Proposed --> Accepted
        Countered --> Accepted
        Countered --> Rejected
        Countered --> OfferExpired
        Accepted --> AgreementHeld: reserve stock
        AgreementHeld --> Consumed: commit checkout
        AgreementHeld --> AgreementExpired: release stock
    }
```

## Run locally

Follow the root setup guide. Apply the incremental migration with `pnpm --filter @fannan/api db:deploy`. Cart storage requires `DATABASE_URL`; the existing identity keys and `REDIS_URL` support user authentication and throttling. Set `TEST_DATABASE_URL` and `TEST_REDIS_URL` to disposable services and run `pnpm --filter @fannan/api test:cart`.

Optional rate overrides use the existing environment convention. Set `AUTH_RATE_CART_READ_IP`, `AUTH_RATE_CART_READ_ACCOUNT` or `AUTH_RATE_CART_READ_DEVICE` to override read defaults of 120/60/60 per minute. Set the equivalent `AUTH_RATE_CART_WRITE_IP`, `AUTH_RATE_CART_WRITE_ACCOUNT` or `AUTH_RATE_CART_WRITE_DEVICE` to override write defaults of 60/30/30. No payment or carrier environment variables are required by the cart.

## Verification and release decision

**NO-GO for a Phase 5 commerce release.** The COD order journey, shipment events, collection evidence and concurrent final purchase remain gated by the decisions above. The cart's concurrent-write checks cover idempotency and version conflicts. They do not assert purchase or inventory-reservation behavior.

| Executed from the repository root on Windows | Result |
| --- | --- |
| `pnpm.cmd install --frozen-lockfile --prod=false` | Passed with `NODE_ENV=test` and `CI=true`. |
| `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd build` | Passed. |
| `pnpm.cmd test` | 19 foundation and unit tests passed. |
| `node --test apps/api/dist-test/test/database.test.js apps/api/dist-test/test/identity.integration.test.js apps/api/dist-test/test/artist.integration.test.js` | 24 tests passed with disposable PostgreSQL and Redis, including the new cart HTTP integration test. The artist/catalog integration suite uses object storage and scanner test doubles. |
| `pnpm.cmd --filter @fannan/api db:validate`, `db:deploy`, `db:status`, then `db:deploy` again | Validation passed. Four migrations applied to a fresh database. Status was up to date and the repeated deploy found no pending migrations. |
| `node --check apps/api/.cache/phase5-cart-acceptance.mjs`, then `& '.\apps\api\.cache\phase5-cart-env.ps1'` | The compiled API passed 51 acceptance checks over 94 HTTP requests. The run used disposable PostgreSQL 17.9 and Redis 7.4.8, plus live RustFS and ClamAV 1.5.5. |

The cart integration test verified physical artwork, cross-user isolation, rejection of digital listings and insufficient stock, unique and multi-quantity constraints, authoritative price refresh, rejection of client-supplied price and buyer ID, no stock reservation, simultaneous retries, stale updates, removal and clearing.

The compiled-app run repeated 49 marketplace regression checks and added two cart workflow checks. The buyer registered and signed in, added the staff-approved physical listing, and read the authoritative total of 17,825 USD cents. Repeating the add returned the same cart and inventory remained at one. Validation returned no warnings for that cart. Anonymous access returned 401 and an unrelated buyer's attempt to remove the cart item returned 404. The [workspace request trace](.cache/phase5-cart-results.json) includes expected and actual statuses. These requests reached RustFS and live ClamAV for the marketplace media workflow. The run did not exercise production AWS configuration.

Earlier compiled-app attempts stopped during QA setup due to stale Phase 4 database assertions and a scanner startup probe that did not handle socket closure. The final run corrected those harness issues and replayed all cases from an empty database.
