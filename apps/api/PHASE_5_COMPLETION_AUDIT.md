# FANNAN Phase 5 Completion Audit

Audit date: 2026-12-17  
Scope: commerce implementation and contract consistency only  
Audit mode: read-only application audit; no production code or policy was changed

## Executive result

**NO-GO for acceptance as the Phase 5 continuation prompt is written.**

The implemented MVP cart-to-checkout slice is functional and its critical implemented tests passed: authenticated ILS checkout, COD collection authorization, shipment event idempotency, cancellation primitives, and concurrent unique-stock protection. However, the continuation prompt requires capabilities that are not implemented: seller confirmation/timeout, an explicit shipment-creation lifecycle, full order completion semantics, offer negotiation and reservation, shipping-quote expiry enforcement, and separate seller orders from a mixed-artist cart. Those are acceptance gaps, not test substitutions.

The current `COMMERCE_CONTRACT.md` intentionally narrows the first release to one seller per checkout, local test shipping, COD, and no offers. That is internally explicit, but it conflicts with the continuation prompt's requirement for seller-specific orders from one checkout. The conflict requires product/engineering sign-off before a GO decision.

## 1. Feature implementation matrix

| Area | Implemented | Evidence | Audit result |
| --- | --- | --- | --- |
| Authenticated customer checkout | Yes | `CommerceController`, `CommerceService`, integration test | Pass |
| Physical published ILS listings | Yes | `validateLines`, catalog/currency migration | Pass |
| Mixed-artist checkout | No; rejected with `MULTI_ARTIST_CART` | `validateLines` | Conflict with continuation prompt |
| Seller confirmation and timeout | No | No seller order-confirmation route/state/timer | Missing |
| Orders and cancellation | Partial | Order creation and buyer cancellation before pending shipment | Partial |
| Shipment creation/dispatch | Partial | Shipment is created at checkout; events can move it to `in_transit` | Missing explicit creation/dispatch workflow |
| Delivery | Partial | `POST /shipments/{id}/events` can record delivered | Implemented event only |
| COD collection | Partial | Staff permission, evidence, idempotent collected state | Refusal/dispute/reconciliation absent |
| Offers | No | No offer models, routes, timers, or reservations | Explicitly deferred, but required by continuation prompt |
| Inventory concurrency | Yes for checkout | Per-artwork advisory locks and conditional decrement | Pass for tested path |
| Stock release | Partial | Buyer cancellation restores quantities once | No broad reservation ledger or release audit |
| Shipping zones/rates | Partial | Three local zones and rates | Rates are code constants, not configuration |
| Quote expiry | No enforcement | Response reports `expiresInSeconds`; no quote ID or expiry validation | Missing |

## 2. Approved versus implemented decisions

The following are explicitly recorded in `COMMERCE_CONTRACT.md` and are implemented or intentionally deferred:

- Authenticated-only checkout: implemented.
- Physical published products only: implemented.
- ILS minor-unit amounts for catalog, cart, checkout, order, shipping, and COD: implemented for the current path. Prices are displayed as shekels with `₪`; 100 minor units equal ₪1.00.
- COD only: implemented; online payments are excluded.
- Local Palestinian zones and international shipping disabled: implemented as a first-release boundary.
- 999 ILS COD cap: enforced in the service and database constraint.
- Offers postponed: intentionally unavailable in this release.
- One seller/order per checkout: explicitly recorded, but conflicts with the continuation prompt's required seller grouping behavior.

The contract is internally clear about the MVP reduction. It is not consistent with the acceptance baseline that requires mixed-artist checkout to produce separate seller orders.

## 3. Currency consistency findings

Current path:

1. Catalog DTO accepts only `ILS`; catalog stores decimal shekel amounts and converts request minor units by dividing by 100.
2. The ILS migration changes the artwork default and rejects existing non-ILS rows unless an approved conversion has happened.
3. Cart returns integer minor-unit amounts and `ILS`; clients format them as shekels with `₪`.
4. Checkout reads the catalog decimal price, calculates shipping in decimal ILS, persists decimal order/payment/shipment amounts, and returns minor-unit amounts.
5. COD payment is constrained to ILS.

No active USD-to-ILS conversion exists, which is correct for the approved first release. The original catalog migration contains a USD default, but the later ILS migration changes the default and rejects non-ILS data; migration replay passed. There is no offer currency path because offers do not exist.

Risks for a future multi-currency release:

- No rate, rate timestamp, rounding policy, or source snapshot exists.
- Order/payment currency is fixed to ILS by schema checks.
- `money()` converts decimals to JavaScript numbers; this is safe only within the current bounded amount contract and should be revisited before larger or multi-currency values.

## 4. Mixed-artist checkout discrepancy

The continuation prompt requires one checkout to create seller-specific orders. The implementation instead rejects any cart containing different `artistProfileId` values with `422 MULTI_ARTIST_CART`.

This is an intentional change in the versioned commerce contract, not an accidental undocumented behavior. It remains an unresolved acceptance conflict because the continuation prompt is the audit baseline. Required decision: either approve the one-seller restriction as the Phase 5 acceptance policy, or require seller grouping with independent order/parcel/payment/shipping aggregates.

## 5. Shipping configuration findings

- Supported zones are an enum and DTO allow-list: `west_bank`, `jerusalem`, `lands_48`.
- Unsupported zones fail validation, so the boundary fails closed.
- Rates are hardcoded constants in `commerce.service.ts` (25, 50, and 70 ILS), not environment/database/provider configuration.
- The contract identifies these as local test-adapter rates, not production-verified carrier rates.
- A quote returns a 30-minute display duration but no quote identity, persisted snapshot, cart/address binding, or server-side expiry check. An expired quote cannot currently be submitted because checkout does not consume a quote at all.
- There is no production carrier label, dispatch, signed webhook, or reconciliation integration.

## 6. Offers and reservation findings

No offer lifecycle is implemented. There are no offer tables, endpoints, expiry jobs, round counters, accepted-price snapshots, one-unit reservations, release events, or negotiated checkout inputs. The documented three-round/72h/48h/24h policy is future policy only.

The implemented checkout decrements available inventory immediately. Buyer cancellation before shipment creation increments it once. There is no durable reservation/hold ledger, which means the continuation prompt's accepted-offer reservation and release requirements cannot be tested or accepted.

## 7. Order lifecycle findings

Implemented states are `pending_collection`, `fulfilling`, `shipped`, `delivered`, and `cancelled`, but the service only directly transitions:

- checkout -> `pending_collection`
- `in_transit` event -> `fulfilling` (only from pending collection)
- `delivered` event -> `delivered`
- buyer cancellation from pending shipment -> `cancelled`

There is no seller confirmation state, confirmation timeout, seller-specific order decision, explicit shipment-created command, or transition to `shipped`. The order can become delivered without a separately verified shipment-created/dispatch workflow. Order completion is therefore not equivalent to the continuation prompt's full seller-to-delivery lifecycle.

## 8. COD and shipping lifecycle findings

COD collection requires the `payments.collect` permission under the admin capability and non-empty evidence. Collection is idempotent for an already-collected payment. Delivery does not automatically collect payment, which is correct separation of facts.

Missing:

- API commands to record `refused` or `disputed`.
- Evidence persistence/audit record tied to the collection command; only payment status/time is persisted.
- Reconciliation between carrier cash, payment, and order completion.
- A rule requiring delivery before staff collection; the current staff endpoint can collect while shipment is still pending.
- Seller confirmation and carrier-verification boundaries.

## 9. Concurrency and security findings

Positive findings:

- Checkout uses a database transaction, per-cart lock, per-artwork advisory locks, and conditional stock decrement.
- Checkout idempotency replays the original response and rejects changed payloads.
- Shipment events use unique event keys and return the prior result on duplicate delivery.
- Unauthorized buyer collection was tested and returned 403.
- Buyer/order and payment reads are scoped to the authenticated buyer.
- Private catalog/media and identity regression tests remained green.

Remaining risks:

- Shipment event idempotency is keyed by `shipmentId:key` but does not fingerprint the event payload; reusing a key with a different status returns the earlier result rather than rejecting the changed command.
- Cancellation restores stock by incrementing inventory but has no explicit stock-release ledger or invariant tying release to an order item, so auditability is limited.
- Shipping event authorization is permission-based but not provider-signature based; this is acceptable only for the documented local test adapter.

## 10. Exact audit commands and actual results

Executed from repository root:

```text
git status --short
pnpm.cmd --filter @fannan/api lint                         PASS
pnpm.cmd --filter @fannan/api typecheck                    PASS
pnpm.cmd --filter @fannan/api build                        PASS
pnpm.cmd --filter @fannan/api test                         PASS on rerun: 19/19
```

The first `test` invocation had one startup-subprocess timeout (`18/19`); the immediate rerun passed all 19. This is recorded rather than hidden.

Against isolated Compose PostgreSQL and Redis (`fannan-phase5-audit-20261217`):

```text
pnpm.cmd --filter @fannan/api db:validate                   PASS
pnpm.cmd --filter @fannan/api db:deploy                     PASS; 7 migrations from empty DB
pnpm.cmd --filter @fannan/api db:status                     PASS; schema up to date
pnpm.cmd --filter @fannan/api db:deploy                     PASS; no pending migrations
pnpm.cmd --filter @fannan/api test:compile                  PASS
node --test apps/api/dist-test/test/database.test.js \
  apps/api/dist-test/test/identity.integration.test.js \
  apps/api/dist-test/test/artist.integration.test.js        PASS; 25/25
```

The 25 integration tests included identity, artist onboarding, catalog/media, cart, and the implemented checkout/COD/shipment test. Disposable containers and the audit volume were removed after execution.

## 11. Failed, blocked, and unexecuted acceptance scenarios

### Passed

- Customer registration/login/profile regression.
- Cart, ILS pricing, physical-only eligibility, and inventory validation.
- Checkout order/payment/shipment creation.
- COD unauthorized access and authorized idempotent collection.
- Duplicate checkout and concurrent unique-item purchase.
- Shipment event delivery and duplicate-event behavior in the implemented test.
- Fresh migration replay, status, and repeat deployment.

### Not executed as acceptance scenarios because they are not implemented

- Complete seller confirmation and timeout journey.
- Separate seller orders from one mixed-artist checkout.
- Offer creation, counter, acceptance, expiry, negotiated checkout, and reservation release.
- Expired shipping quote rejection.
- Explicit shipment creation and dispatch workflow.
- Refused/disputed COD and reconciliation.
- Order completion after all seller/carrier/payment conditions.

These are **missing**, not passed by substituting unit tests.

## 12. Required business decisions

1. Confirm whether the one-seller checkout restriction supersedes the continuation prompt's separate seller-order requirement.
2. Decide whether Phase 5 acceptance includes offers now or formally moves them to a later phase.
3. Define seller confirmation, confirmation timeout, cancellation, and independent order states.
4. Define explicit shipment creation/dispatch and order-completion transitions.
5. Decide whether shipping rates must be environment/database/provider configurable before acceptance; current rates are local test defaults.
6. Define quote persistence/expiry semantics and whether checkout must consume a quote ID.
7. Define refused/disputed COD commands, evidence retention, delivery gating, and reconciliation.
8. Before international currency support, approve rate source, timestamp, rounding, and order currency snapshots.

## Final recommendation

**NO-GO.** The implemented single-seller/local-COD MVP slice is stable under the executed tests, but the full Phase 5 continuation acceptance workflow is not complete. Acceptance can proceed only after the mixed-artist requirement is explicitly resolved and the missing offer, seller confirmation, quote expiry, shipment, COD exception, and completion requirements are either implemented or formally removed from the Phase 5 contract.
