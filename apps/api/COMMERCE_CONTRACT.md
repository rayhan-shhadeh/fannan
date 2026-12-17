# FANNAN commerce contract

Version 0.3.0. Phase 5 Increments A-E implement the authenticated cart, ILS checkout, COD payment collection, and local shipping events. Offers and international shipping are postponed from the first release. Paths are relative to `/api/v1`.

## Approved scope

- Use the authenticated customer identity as buyer. An artist with customer capability can buy. Guest checkout and anonymous orders are disabled.
- Only eligible published physical artwork can enter the purchase flow. Catalog publication and discovery rules for digital artwork continue to apply.
- PostgreSQL owns stock. Cart writes never reserve inventory. Checkout must revalidate price, seller and product eligibility, stock, currency, and any agreement before committing.
- Persist exact decimal money. Return integer minor-unit amounts with the currency code. The first release uses Israeli New Shekel (ILS) throughout catalog artwork, cart totals, checkout, orders, COD, and local shipping. Prices are displayed as shekels with `₪`; 100 minor units equal ₪1.00. The API determines prices, totals and discounts.
- Cash on Delivery is the sole payment method. Order placement, delivery and verified cash collection are separate facts.
- Negotiation is postponed and unavailable in the first release. The cart and checkout contracts must not accept offer IDs or negotiated prices.
- Shipping uses a provider-neutral boundary. Only a verified delivery event can record delivery. A delivery event alone cannot record collection.

## Approved Phase 5 decisions

- Checkout rejects carts containing products from more than one artist. The first release creates one seller order and one parcel per checkout.
- Future offers use three total rounds, 72 hours for an initial offer, 48 hours for a counter-offer, and 24 hours for an accepted agreement. Offers apply to one unit, reject amounts above the listing price, omit notes, and reserve one unit on acceptance. These rules are recorded for the later offer increment and are unavailable now.
- Checkout creates an order in `pending_collection`. COD collection is separate from order placement and shipment delivery.
- The first release supports local Palestinian shipping and a separate international shipping path. Local zones are `west_bank` (الضفه الغربيه), `jerusalem` (القدس), and `48_lands` (اراضي ال 48). Local addresses require recipient name, phone, city, address line 1, and optional address line 2. International addresses additionally require country, region, and postal code.
- Shipping quote responses advertise a 30-minute validity window. The current MVP checkout recalculates shipping from the submitted local zone; quote identity, persistence, binding, and server-side expiry enforcement are production-launch requirements and are not part of the frozen MVP acceptance path.
- Customer cancellation is allowed before shipment creation. Stock is released once. Cancellation after shipment creation requires fulfillment review.
- The first release uses a local shipping test adapter. Production carrier integration remains gated on provider credentials, signed events, rates, zones, and reconciliation rules.
- COD payment states are `pending_collection`, `collected`, `refused`, and `disputed`. The current MVP exposes authorized staff collection with non-empty evidence; it does not yet enforce delivery gating, refusal/dispute workflows, or reconciliation. Those are production-launch requirements.
- Staff permissions are `payments.collect`, `payments.review`, `shipping.manage`, and `shipping.events`, all under the existing admin capability.
- Local shipping rates are 25 ILS for `west_bank`, 50 ILS for `jerusalem`, and 70 ILS for `48_lands`. International shipping is disabled in the first release.
- The maximum COD order amount is 999 ILS and is uniform across all local zones.
- International currencies and conversion may be added later. Any future conversion must use an approved provider or configured rate, a rate timestamp, explicit rounding, and a currency snapshot on the order. It is outside the first release.

## Remaining inputs required before checkout and shipping implementation

- None for the first-release currency boundary. International currency conversion remains a future contract decision.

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

A cart returns `{id, items, subtotal, discounts, total, currency, version}`. Items return `{itemId, productId, quantity, unitPrice}`. Money fields return `{amountMinor, currency}`; 100 minor units display as ₪1.00. Discounts are zero in this increment. Cart pricing uses the current public catalog price for eligible products. An ineligible line remains removable and shows its previously recorded unit price. Unavailable and insufficient-stock lines are excluded from totals and flagged by validation. Validation also flags differences from the price last observed when adding or updating a line. Warnings are `{itemId, code}` with `PRODUCT_UNAVAILABLE`, `INSUFFICIENT_STOCK` or `PRICE_CHANGED`.

A cart line accepts an integer quantity from 1 to 1,000,000, matching the existing inventory bound. A unique listing requires exactly one. Ineligible listings and other customers’ item IDs return 404. Inadequate stock returns 409, invalid unique quantities return 422, stale versions return `409 VERSION_CONFLICT`, and reusing a key on the same operation for different input returns `409 IDEMPOTENCY_KEY_REUSED`. Successful retries return their original result. A PostgreSQL transaction serializes mutations for the same customer and commits the replay record atomically with the change.

The authenticated-only flow uses one persistent active cart per user. Section 6.8’s merge route serves the guest-cart path. No guest cart or merge route is exposed. Offer-aware line pricing and durable cart event delivery remain follow-on work. The catalog and cart API use existing shared error handling and request correlation.

## Resolved policy record and remaining implementation details

| Decision to approve | Evidence and impact | Recommended MVP |
| --- | --- | --- |
| **Offers** | Resolved for the later increment. The feature is disabled in the first release. | Implement after checkout is stable. |
| **Checkout and seller grouping** | Mixed-artist checkout is rejected. One checkout creates one seller order and one parcel. | Implement seller validation before order creation. |
| **Stock lifecycle** | Inventory is reserved at checkout, cancellation is allowed before shipment creation, and each release is atomic and one-time. | Track holds and sold units durably in PostgreSQL. |
| **Delivery eligibility and privacy** | Local and international address schemas are separate. Local shipping uses three Palestinian regions. Quotes expire after 30 minutes. | Add configured local zones and rates, then add international support behind the same provider-neutral boundary. |
| **COD payment** | `pending_collection`, `collected`, `refused`, and `disputed` are the canonical states. | Implement idempotent collection events and evidence auditing. |
| **Shipping and fulfillment** | Local test adapter first. Production carrier integration requires signed events, operational permissions, and reconciliation. | Implement the adapter and keep live carrier integration blocked until its contract is supplied. |

### Deferred endpoint inventory

- Offers per 6.12 are reserved and return an unavailable-feature response in the first release. When enabled, they will use `POST /products/{id}/offers`, `GET /offers`, `GET /offers/{id}`, and the counter, accept, reject and expire commands.
- Checkout and orders are implemented as `POST /checkout/quote`, `POST /checkout`, `GET /orders`, `GET /orders/{id}`, and `POST /orders/{id}/cancel`.
- Payment reads and authorized COD collection are implemented as `GET /payments/{id}` and `POST /payments/{id}/collect`. Payment intent and online-payment webhook routes remain excluded.
- Local shipping is implemented as `GET /shipping/methods`, `POST /shipping/quotes`, and permission-protected `POST /shipments/{id}/events`. Live carrier labels/tracking integrations remain gated.

### Implemented Phase 5 contract

Checkout accepts the authenticated cart plus a local shipping address and an idempotency key. It rejects mixed-artist carts, digital products, stale prices, unavailable listings, invalid inventory, and totals above 999 ILS (99,900 minor units). Successful checkout atomically decrements stock, creates one order/payment/shipment aggregate, and clears the cart. Replays return the original response; a reused key with different input returns 409.

Orders begin in `pending_collection`; shipment transitions are `pending -> created -> in_transit -> delivered` (or `exception`/`cancelled` where permitted). COD collection is independent and requires `payments.collect` or admin authorization plus evidence. Delivery never implies collection. Cancellation is allowed before shipment creation and releases stock once. All command mutations use PostgreSQL transactions, optimistic versions, idempotency replay records, and per-artwork advisory locks.

### Proposed lifecycle diagrams for approval

The diagrams show the approved checkout, COD, shipping, and future-offer transitions.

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

**Phase 5 implementation verification:** the commerce integration journey is green against disposable PostgreSQL and Redis. Production carrier integration, international shipping/currency conversion, and offers remain intentionally unavailable.

| Executed from the repository root on Windows | Result |
| --- | --- |
| `pnpm.cmd install --frozen-lockfile --prod=false` | Passed with `NODE_ENV=test` and `CI=true`. |
| `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd build` | Passed. |
| `pnpm.cmd test` | 19 foundation and unit tests passed. |
| `node --test apps/api/dist-test/test/database.test.js apps/api/dist-test/test/identity.integration.test.js apps/api/dist-test/test/artist.integration.test.js` | 24 tests passed with disposable PostgreSQL and Redis, including the new cart HTTP integration test. The artist/catalog integration suite uses object storage and scanner test doubles. |
| `pnpm.cmd --filter @fannan/api db:validate`, `db:deploy`, `db:status`, then `db:deploy` again | Validation passed. Four migrations applied to a fresh database. Status was up to date and the repeated deploy found no pending migrations. |
| `pnpm.cmd --filter @fannan/api test:commerce` with isolated Compose PostgreSQL/Redis | Passed: checkout, ILS totals, COD collection authorization/idempotency, shipment delivery, and concurrent unique-stock checkout (1x 201, 1x 409). Seven migrations applied from scratch. |
| `node --check apps/api/.cache/phase5-cart-acceptance.mjs`, then `& '.\apps\api\.cache\phase5-cart-env.ps1'` | The compiled API passed 51 acceptance checks over 94 HTTP requests. The run used disposable PostgreSQL 17.9 and Redis 7.4.8, plus live RustFS and ClamAV 1.5.5. |

The cart integration test verified physical artwork, cross-user isolation, rejection of digital listings and insufficient stock, unique and multi-quantity constraints, authoritative price refresh, rejection of client-supplied price and buyer ID, no stock reservation, simultaneous retries, stale updates, removal and clearing.

The compiled-app run repeated 49 marketplace regression checks and added two cart workflow checks. The buyer registered and signed in, added the staff-approved physical listing, and read the authoritative total of 17,825 ILS minor units (₪178.25). Repeating the add returned the same cart and inventory remained at one. Validation returned no warnings for that cart. Anonymous access returned 401 and an unrelated buyer's attempt to remove the cart item returned 404. The [workspace request trace](.cache/phase5-cart-results.json) includes expected and actual statuses. These requests reached RustFS and live ClamAV for the marketplace media workflow. The run did not exercise production AWS configuration.

Earlier compiled-app attempts stopped during QA setup due to stale Phase 4 database assertions and a scanner startup probe that did not handle socket closure. The final run corrected those harness issues and replayed all cases from an empty database.
