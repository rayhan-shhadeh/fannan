# Phase 5 Currency Terminology Normalization Report

Date: 2026-12-17  
Scope: active catalog/cart/checkout/shipping/COD terminology only

## Summary

FANNAN now uses Israeli New Shekel (`ILS`) terminology throughout the active API. Integer minor-unit values use neutral names, primarily `amountMinor`; user-facing documentation describes display values as shekels with `₪`. The conversion rule is explicit: **100 minor units = ₪1.00**.

No database columns, stored monetary values, currency policies, shipping zones, COD ceiling, inventory behavior, state machines, or offer policy were changed.

## 1. Files and fields changed

- `apps/api/src/catalog/catalog.dto.ts`: catalog price input is `amountMinor` instead of generic `amount`.
- `apps/api/src/catalog/catalog.service.ts`: converts `amountMinor` to the existing exact decimal database value.
- `apps/api/src/catalog/catalog.shared.ts`: public catalog price output is `{ amountMinor, currency }`.
- `apps/api/src/cart/cart.service.ts`: cart money output is `{ amountMinor, currency }`; internal integer variable is `amountMinor`.
- `apps/api/src/cart/cart.controller.ts`: Swagger describes `amountMinor` and the 100-to-₪1.00 relationship.
- `apps/api/src/commerce/commerce.service.ts`: checkout, order, payment, quote, and shipping money objects use `amountMinor`; shipping method amount fields are named `amountMinor`.
- `apps/api/test/artist.integration.test.ts`: request fixtures, response types, and assertions use `amountMinor`.
- Ignored local acceptance harnesses under `apps/api/.cache/`: active catalog fixtures and cart assertions use `amountMinor`.
- `README.md`, `apps/api/COMMERCE_CONTRACT.md`, `apps/api/PHASE_4_ACCEPTANCE_REPORT.md`, and `apps/api/PHASE_5_COMPLETION_AUDIT.md`: removed obsolete terminology and document shekel display/minor-unit semantics.
- Prisma schema and migrations: no changes were required. Existing decimal columns and ILS constraints remain intact.

No web/mobile currency utility exists in this repository; the reserved applications/packages are not present. Clients should format `amountMinor` using their locale and the `₪` symbol, with at most two decimal places.

## 2. API examples

Before:

```json
{
  "price": { "amount": 12345, "currency": "ILS" },
  "total": { "amount": 14845, "currency": "ILS" }
}
```

After:

```json
{
  "price": { "amountMinor": 12345, "currency": "ILS" },
  "total": { "amountMinor": 14845, "currency": "ILS" }
}
```

The values are unchanged: `12345` remains 12345 minor units and displays as `₪123.45`; `14845` displays as `₪148.45`.

## 3. Internal money representation

- PostgreSQL/Prisma continues storing exact decimal shekel amounts in existing `DECIMAL(15,2)` columns.
- API inputs and outputs use integer minor units named `amountMinor`.
- Arithmetic continues using Prisma `Decimal`; no JavaScript floating-point arithmetic was introduced.
- ILS is the only supported currency. No conversion or additional currency was added.
- Existing catalog, cart, order, shipment, payment, and shipping values are not reinterpreted.

## 4. Monetary-value preservation

Confirmed: this change is terminology and API-field normalization only. No stored monetary values or database columns were changed. The existing ILS migration remains the authority for the ILS-only data constraint.

## 5. Obsolete terminology search

Command executed:

```text
rg -n -i "<deprecated-subunit-terms>" . --glob '!node_modules/**' --glob '!apps/api/dist/**' --glob '!apps/api/dist-test/**' --glob '!**/.cache/**'
```

Result: no matches. There are no remaining active or historical migration references containing the deprecated subunit terminology in the repository search scope.

## 6. Verification commands and actual results

Passed:

```text
pnpm.cmd --filter @fannan/api db:validate   PASS
pnpm.cmd --filter @fannan/api lint          PASS
pnpm.cmd --filter @fannan/api typecheck     PASS
pnpm.cmd --filter @fannan/api build         PASS
pnpm.cmd --filter @fannan/api test          PASS; 19/19 tests
```

Migration files were unchanged, so no migration replay was required for this terminology-only change. The schema validation command passed.

Blocked:

```text
pnpm.cmd --filter @fannan/api test:commerce
```

The test could not start its disposable PostgreSQL/Redis environment because Docker Desktop’s Linux engine was unavailable:

```text
failed to connect to the docker API ... dockerDesktopLinuxEngine ... The system cannot find the file specified
```

Therefore the post-normalization commerce integration test is **not claimed as passed**. A prior pre-normalization commerce run existed, but it does not substitute for rerunning after the API field rename.

## 7. Compatibility concerns

`amount` was renamed to `amountMinor` in the catalog, cart, checkout, quote, shipping, and payment money contracts. Repository inspection found no web/mobile consumers or shared contract packages; only API tests and documentation consumed the field, and those were updated.

This is still a versioned API response/request-field change for any external client not present in this repository. Before deployment, clients must migrate from `amount` to `amountMinor`, or a separate compatibility alias/version must be approved. Database compatibility is unaffected.

Final status: terminology normalization is implemented and static/foundation verification passes; commerce integration verification remains blocked until Docker Desktop is running.

## 8. Post-normalization commerce verification (2026-12-17)

Docker verification commands:

```text
docker version
docker context show
docker info --format '{{.ServerVersion}} {{.OperatingSystem}}'
```

Result: **BLOCKED**. The selected context was `desktop-linux`, but Docker Desktop's Linux engine was unavailable because the `dockerDesktopLinuxEngine` named pipe did not exist. The client reported Docker 29.1.3, but no server connection was available.

The attempted isolated commerce command was:

```text
docker compose -p fannan-currency-20261217 --env-file .env.example up -d --wait --wait-timeout 90
pnpm.cmd --filter @fannan/api db:deploy
pnpm.cmd --filter @fannan/api test:commerce
docker compose -p fannan-currency-20261217 down --volumes
```

It could not start PostgreSQL or Redis because the Docker engine was unavailable. No substitute integration result is claimed.

Repeated post-normalization static verification:

```text
pnpm.cmd --filter @fannan/api lint       PASS
pnpm.cmd --filter @fannan/api typecheck  PASS
pnpm.cmd --filter @fannan/api build      PASS
pnpm.cmd --filter @fannan/api test       PASS; 19/19 tests
```

The updated `amountMinor` contract is covered by the changed catalog, cart, checkout, quote, order, shipping, payment fixtures, and assertions, but live PostgreSQL/Redis HTTP verification of those paths remains pending Docker Desktop recovery. Stored-value preservation is established by the unchanged Prisma schema/migrations and the unchanged numeric fixtures; it has not been revalidated through live commerce HTTP in this post-normalization run.
