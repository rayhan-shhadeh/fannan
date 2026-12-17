# FANNAN Phase 5 MVP Acceptance Contract

Date: 2026-12-17  
Status: **GO — all included MVP acceptance criteria are verified**

This document freezes Phase 5 as the authenticated commerce MVP. It does not authorize Phase 6 or any deferred feature implementation.

## Frozen MVP scope

The included MVP is:

- Authenticated customer checkout only; an artist may purchase using the customer capability.
- Published physical artwork only.
- One artist per checkout.
- ILS only, with exact decimal storage and integer API minor-unit fields named `amountMinor`.
- Shekel display convention: `100` minor units = `₪1.00`, with up to two display decimals.
- Cash on Delivery only.
- Local Palestinian shipping zones only: `west_bank`, `jerusalem`, and `lands_48`.
- Current local shipping rates are test-adapter defaults: 25, 50, and 70 ILS respectively.
- Existing cart concurrency, checkout idempotency, inventory decrement, cancellation, and shipment-event behavior.

## Included acceptance criteria

| Area | Acceptance criteria | Evidence/status |
| --- | --- | --- |
| Identity and access | Only authenticated customer-capable users can read carts, checkout, view their orders/payments, or cancel their own order. Staff permissions protect COD collection and shipment events. | Verified by the full 25-test disposable PostgreSQL/Redis regression suite and the commerce run. |
| Catalog price contract | Product creation/retrieval accepts and returns `{ amountMinor, currency: "ILS" }`; existing stored decimal price remains unchanged. | Verified over HTTP in the full regression/commerce run. |
| Cart | Cart totals and line prices return `amountMinor`; only eligible published physical listings can be purchased; cart writes preserve optimistic version/idempotency behavior and do not reserve stock. | Verified over HTTP and database-backed tests. |
| Checkout | Checkout accepts one local address, rejects mixed artists/digital/unavailable/stale/invalid inventory, enforces the 999 ILS ceiling, creates one order/payment/shipment, decrements stock atomically, clears the cart, and replays identical idempotency keys. | Verified by the post-normalization commerce suite: 2/2 tests passed. |
| Monetary consistency | Catalog, cart, quote, order, shipping, and COD responses use `amountMinor` and `ILS`; values preserve their prior numeric meaning. | Verified by HTTP assertions for catalog/cart/quote/order/payment/shipping amounts and unchanged migration replay. |
| Shipping | Only the three local zones are accepted; unsupported zones fail validation; test-adapter fees are returned in ILS minor units. | Verified by DTO/service behavior and the live quote assertion. Rates remain code defaults, not production carrier configuration. |
| Order details | Buyer can retrieve their order with item, total, address, payment, and shipment representations; unrelated buyers cannot retrieve it. | Verified by the live commerce test. |
| Cancellation | Buyer cancellation is allowed only while order and shipment are pending; inventory is restored once and the order/shipment become cancelled. | Added verification test passed; repeated cancellation did not release stock again. |
| Shipment events | Authorized staff can record allowed shipment events; duplicate event keys are idempotent; delivery does not automatically collect COD. | Verified by the live commerce test. |
| COD | Authorized staff with `payments.collect` and evidence can mark payment collected; repeated collection is idempotent; buyer collection is rejected. | Verified by the live commerce test. Delivery gating and reconciliation remain production-launch blockers. |
| Quality gates | Prisma validation, lint, typecheck, build, and API tests pass. | Passed in the current run; API tests 19/19. |

## Explicitly deferred and outside Phase 5 MVP acceptance

The following must not be treated as missing MVP test failures because they are intentionally deferred:

- Offers and negotiation.
- Accepted-offer reservations and release.
- Mixed-artist checkout or seller grouping. The frozen MVP rejects mixed-artist carts.
- Seller confirmation and confirmation timeout.
- Production carrier integrations, labels, live tracking, and signed provider events.
- International shipping and currency conversion.
- Online payment gateways and webhooks.
- COD refusal, dispute, reconciliation, and advanced order-completion automation.

## Production-launch blockers

These are outside the frozen MVP implementation scope but must be resolved before production commerce launch:

1. COD delivery gating: collection must be tied to an approved delivery/carrier event or an explicitly governed operational override.
2. COD evidence auditability: persist immutable evidence metadata, reviewer identity, timestamp, and reconciliation references.
3. Seller fulfillment operations: define operational ownership for shipment creation, dispatch, exceptions, and completion.
4. Shipping configuration: move test-adapter rates into reviewed configuration/provider data and verify zones, rates, signed events, and reconciliation.
5. Quote enforcement: add persisted quote identity, cart/address binding, expiry validation, and an approved stale-quote behavior if required for launch.
6. External-client compatibility: clients must migrate from the prior generic money field to `amountMinor`, or an approved compatibility alias/version must be provided.

## Verification record

### Passed in the current post-normalization run

```text
pnpm.cmd --filter @fannan/api db:validate   PASS
pnpm.cmd --filter @fannan/api lint          PASS
pnpm.cmd --filter @fannan/api typecheck     PASS
pnpm.cmd --filter @fannan/api build         PASS
pnpm.cmd --filter @fannan/api test          PASS; 19/19 tests
```

The repository search for obsolete currency terminology returned no matches. Prisma schema and migrations were not changed, so no new migration replay was required for this documentation/contract update.

### Completed post-normalization integration verification

The required post-normalization commerce integration was completed using isolated Compose project `fannan-postnorm-final-20261217`:

```text
docker version
docker context show
docker info --format '{{.ServerVersion}} {{.OperatingSystem}}'
docker compose -p fannan-postnorm-final-20261217 --env-file .env.example up -d --wait --wait-timeout 90
pnpm.cmd --filter @fannan/api db:deploy
pnpm.cmd --filter @fannan/api test:commerce
docker compose -p fannan-postnorm-final-20261217 down --volumes
```

Results:

- Docker client/server connectivity: PASS; Docker Desktop 4.55.0, Linux engine.
- Seven migrations from an empty database: PASS.
- Migration status: PASS; schema up to date.
- Commerce integration: PASS; 2/2 tests.
- `amountMinor` catalog/cart/quote/order/shipping/payment assertions: PASS.
- Cancellation and exactly-once stock release assertion: PASS.
- Full database/identity/artist/catalog/cart regression: PASS; 25/25 tests.

The disposable project and volume were removed after the run. Existing Docker projects and volumes were not touched.

## Acceptance decision

**GO — all included MVP acceptance criteria are verified.**

The scope is frozen. No Phase 6 work begins automatically. Production-launch blockers remain documented above, including COD delivery gating, evidence auditability, seller fulfillment operations, shipping configuration, and quote enforcement.
