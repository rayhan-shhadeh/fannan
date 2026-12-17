# FANNAN Phase 6 Implementation Plan

Phase 6.0 is architecture/documentation only. This plan does not start implementation automatically.

## 6.0 Frontend architecture (current)

- Create the web, mobile, shared contract, API client, token, validation, and utility boundaries.
- Confirm backend OpenAPI generation and contract discrepancy policy (`amountMinor`, authenticated-only frozen commerce).
- Record environment, auth, localization, accessibility, media, caching, and dependency rules.
- Exit criteria: architecture documents reviewed and no unresolved boundary decision blocks 6.1.

## 6.1 Next.js foundation, routing, localization, and design system

- Scaffold independently deployable `apps/web` only.
- Add App Router locale boundary, root layouts, error/loading boundaries, API client adapter, token mapping, fonts, and RTL/LTR foundations.
- Add accessibility and CI checks without implementing marketplace pages.
- Exit criteria: localized shell renders in both locales and API health/auth boundaries are tested.

## 6.2 Homepage and navigation

- Implement public shell, header, footer, navigation, homepage composition, responsive layouts, metadata, and empty/loading states.
- Exit criteria: keyboard, mobile, RTL/LTR, SEO, and responsive QA pass.

## 6.3 Artwork discovery, search, filters, and categories

- Implement server-oriented listing/search/category routes using backend pagination, filters, localized content, media references, and `amountMinor` formatting.
- Exit criteria: Arabic/English search, URL state, pagination, no-results, error, and cache privacy tests pass.

## 6.4 Artwork details and artist profiles

- Implement artwork gallery/detail and public artist profile views with authorized media and visibility rules.
- Exit criteria: private/draft content is inaccessible, media alternatives and SEO metadata pass QA.

## 6.5 Authentication and customer account

- Implement web server session boundary, login/logout/refresh handling, account/profile pages, capability-aware navigation, and recovery states.
- Exit criteria: refresh token never reaches browser JavaScript; expiry/revocation/unauthorized flows pass.

## 6.6 Cart and checkout

- Implement authenticated cart, validation warnings, ILS `amountMinor` display, address/shipping forms, COD confirmation, idempotent submit, conflicts, and recovery.
- Do not duplicate totals, inventory, authorization, or shipping policy.
- Exit criteria: live backend contract tests cover cart, checkout, cancellation, shipping, and COD states.

## 6.7 Orders and customer order tracking

- Implement order list/detail, shipment status, cancellation where allowed, COD state presentation, and safe refresh/error states.
- Exit criteria: ownership, lifecycle, polling/revalidation, and PII privacy tests pass.

## 6.8 Responsive QA, accessibility, and integration testing

- Test both locales, 320px/400% reflow, keyboard, screen readers, reduced motion, network failures, media, security, and end-to-end customer purchase flow.
- Exit criteria: release checklist and backend integration evidence are complete.

## Mobile implementation track

After web foundation stabilizes, scaffold `apps/mobile` with Expo Router, secure credential storage, shared contracts/client, theme/token mapping, localization, and network/error foundations. Implement mobile discovery, auth, cart/checkout, orders, and artist workflows as separate UI work. No mobile screen implementation is part of Phase 6.0.

## Dependency order

```text
6.0 architecture -> 6.1 web/shared foundation -> 6.2 shell
                         -> 6.3 discovery -> 6.4 details
                         -> 6.5 auth/account -> 6.6 cart/checkout
                         -> 6.7 orders -> 6.8 QA
mobile foundation follows 6.1 and reuses contracts/client/tokens
```

## Risks and approval gates

- Approve generated OpenAPI plus reviewed aliases before creating `packages/api-contracts`.
- Resolve Section 06 legacy guest-checkout and generic-money wording against the implemented frozen MVP before client release.
- Confirm web refresh-cookie integration boundary and deployment topology in 6.1.
- Confirm font licensing/self-hosting and mobile secure-storage library before dependency installation.
- Keep deferred backend features out of UI scope; deferred routes must not be invented by frontend clients.
