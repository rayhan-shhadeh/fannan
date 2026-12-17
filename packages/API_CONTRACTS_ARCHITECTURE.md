# FANNAN API Contracts Architecture

Status: Phase 6.0 architecture; no contract package is implemented yet.

## Source and discrepancies

The NestJS implementation and versioned contracts in `apps/api` are authoritative for frontend work. The current backend exposes identity, artist onboarding, catalog/discovery, cart, and frozen Phase 5 commerce routes. The repository has no web/mobile consumers or shared contract package.

Two documentation discrepancies must remain visible:

1. Some Section 06 examples describe generic money `amount`; the implemented normalized API uses `amountMinor` with `currency: 'ILS'`. Frontend contracts must use `amountMinor`.
2. Some Section 06 documents retain guest-checkout and future workflow language; the frozen Phase 5 MVP is authenticated-only, one artist per checkout, physical published artwork, local shipping, and COD.

These are documentation alignment items, not new frontend business rules. Do not silently reinterpret backend responses.

## Contract package contents

`packages/api-contracts` should expose types for:

- Common errors, request IDs, pagination, cursors, ETags, and idempotency.
- Authentication, sessions, user profile, capabilities, and permissions.
- Artist profile/application and private evidence summaries.
- Artwork, localized catalog content, categories, discovery, and media references.
- Cart and validation warnings.
- Frozen commerce: shipping input/quotes, orders, payments, shipments, and `amountMinor` money.

Each type must cite its backend controller/DTO/service source in comments or a generated-source map. Unknown fields must be tolerated in clients; required fields and enums must be tested against live OpenAPI/HTTP behavior.

## Recommended contract strategy

Use OpenAPI as the transport baseline and generate a checked-in TypeScript client/types artifact, with a small handwritten domain-normalization layer for discriminated unions and platform-safe helpers. The backend already configures Swagger and is the least ambiguous source for paths and DTO validation.

Trade-offs:

- Generated types reduce drift and preserve endpoint/status/header details, but generated output is noisy and may require curated aliases.
- Handwritten types are readable, but the existing Section 06 discrepancies and evolving response shapes make silent drift likely.
- Runtime schemas should be added only where generated OpenAPI cannot express the required checks; server validation remains authoritative.

The recommendation is generated transport types plus reviewed handwritten aliases, validated in CI against the backend OpenAPI document. Do not generate frontend pages or state from the schema.

## Compatibility and money

The prior generic money field must not be reintroduced. `amountMinor` is the current API contract; clients format it as ₪ with up to two decimal places and never use floating-point arithmetic for calculations. Any future breaking contract requires an API version/migration note.
