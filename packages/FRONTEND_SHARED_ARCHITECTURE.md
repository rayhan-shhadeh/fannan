# FANNAN Frontend Shared Architecture

Status: Phase 6.0 architecture; packages are reserved, not implemented.

## Dependency direction

```text
apps/web    -> api-client -> api-contracts -> utils
apps/mobile -> api-client -> api-contracts -> utils
apps/web    -> design-tokens
apps/mobile -> design-tokens
apps/*      -> validation (only where schemas are transport-compatible)
```

Shared packages must not import Next.js, Expo, React Native, browser storage, native secure storage, Prisma, NestJS, or provider SDKs. Applications own UI, routing, storage adapters, and platform behavior.

## Planned packages

- `packages/design-tokens`: brand, typography, spacing, sizing, breakpoint, elevation, and accessibility token values.
- `packages/api-contracts`: TypeScript request/response types and enums traceable to implemented `/api/v1` routes.
- `packages/api-client`: transport primitives, error normalization, cancellation, locale/request headers, safe retries, and idempotency metadata; no UI or storage assumptions.
- `packages/validation`: only shared input-shape schemas that can run identically on web and mobile. Backend validation remains authoritative.
- `packages/utils`: platform-neutral formatting, cursor helpers, money formatting, and bidi-safe utilities.

No shared state-management package or universal component package is justified at Phase 6.0.

## Authentication boundary

The API client accepts a platform-provided credential adapter. Web uses a server-side/session-safe access-token context and Secure HttpOnly refresh cookie; browser JavaScript never reads the refresh token. Mobile uses Expo-compatible secure storage for refresh credentials and keeps access tokens in memory where practical. Refresh rotation, replay detection, logout, and authorization remain backend-owned.

## Shared money and errors

Money contracts use `{ amountMinor: number, currency: 'ILS' }`; 100 minor units display as ₪1.00. Database decimal storage is not exposed. `formatMoney` is presentation-only and never used to calculate totals. Errors preserve the backend envelope `{ error: { code, message, details, requestId } }`.

## Localization

Shared utilities provide locale-aware dates, numbers, and ILS display formatting. Translation resources stay in the application or a future dedicated i18n package; domain content translations are API data. Both clients support `ar`/RTL and `en`/LTR.

## Boundary rules

- Never duplicate price, inventory, checkout, authorization, payment, or shipping rules in clients.
- Never expose refresh tokens, storage credentials, private media URLs, or PII in logs/analytics.
- Server state is fetched and cached by each application; temporary UI/form state remains local.
- Add a shared package only when both platforms have a stable, platform-neutral use case.
