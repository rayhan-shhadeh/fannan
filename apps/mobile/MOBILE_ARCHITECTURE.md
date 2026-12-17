# FANNAN Mobile Architecture

Status: Phase 6.0 architecture only. No screens or Expo project are implemented.

## Stack and boundaries

`apps/mobile` will be an independently deployable Expo React Native TypeScript application using Expo Router. It consumes the same `/api/v1` contracts and business rules as web, but owns mobile navigation, UI, storage adapters, permissions, and device behavior.

```text
Expo Router screen -> feature UI -> typed api-client -> /api/v1 NestJS API
```

## Project structure

```text
apps/mobile/
  app/{(public),(auth),(customer),(artist)}/
  src/features/{catalog,search,artist,categories,cart,checkout,orders,account,notifications}/
  src/components/{ui,layout,feedback}/
  src/lib/{api,auth,i18n,formatting,storage,notifications,config}/
  src/theme/
```

Use route groups for public, auth, customer, and artist surfaces. Root layout owns providers, locale direction, theme, authentication bootstrap, and global error handling. Deep links re-check API authorization and ownership.

## Authentication and secure storage

Refresh credentials are stored only through an Expo-compatible platform-secure storage adapter (Keychain/Keystore-backed). Access tokens remain in memory where practical. Never place tokens in ordinary preferences, URLs, logs, analytics, or bundles. The client handles rotation, expiry, replay/revocation responses, logout, and reauthentication through the backend contract.

## State and network behavior

API resources are server state and should use a mobile-compatible query/cache layer selected during implementation. Screen state, filters, dialogs, navigation, and form drafts remain local. The MVP is not offline-first: safe public reads may be stale and retryable, but order/cart/payment/inventory mutations are never presented as successful without a confirmed API response. Every retryable command supplies idempotency metadata.

## Localization and accessibility

Support `ar`/RTL and `en`/LTR from the root through navigation, forms, icons, typography, and error states. Guests may retain a device preference; authenticated preference is backend data. Format dates, quantities, and ILS `amountMinor` values with locale-aware helpers and display `₪` with up to two decimals. Support dynamic text, safe areas, keyboard avoidance, screen readers, contrast, non-color status, and 44px touch targets.

## Media and device capabilities

Use authorized backend media flows and no storage credentials. Provide image placeholders, retry states, alt/accessibility descriptions, and entitlement checks. MVP may use secure storage, camera/photo selection for artist media, and push-token registration where required. Do not add contacts, location, Bluetooth, or other native capabilities without approval.

## Errors, notifications, and deep links

Normalize the common backend error envelope and preserve request IDs for support. Loading, empty, validation, conflict, unauthorized, offline, and server errors are explicit translated states. Push content is backend-owned/localized; clients do not invent order/payment wording. Notification taps and links resolve only after auth/visibility/ownership checks.

## Platform QA

Test Android and iOS builds, secure-storage failures, denied permissions, RTL/LTR, dynamic type, keyboard and safe areas, interrupted networks, deep links, screen readers, reduced motion, and image performance. Mobile UI components are not shared with web.
