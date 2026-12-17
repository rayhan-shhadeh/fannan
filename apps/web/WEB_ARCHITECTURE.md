# FANNAN Web Architecture

Status: Phase 6.0 architecture only. No pages or components are implemented.

## Stack and boundaries

`apps/web` will be an independently deployable Next.js App Router application using React and TypeScript. It consumes only the shared typed API boundary and never accesses PostgreSQL, Prisma, Redis, S3 credentials, or carrier providers.

```text
route -> feature UI -> typed api-client -> /api/v1 NestJS API
```

## Route model

Use locale-prefixed route groups with stable public URLs:

```text
app/[locale]/(public)/page.tsx
app/[locale]/(public)/discover/page.tsx
app/[locale]/(public)/search/page.tsx
app/[locale]/(public)/artworks/[id]/page.tsx
app/[locale]/(public)/artists/[id]/page.tsx
app/[locale]/(auth)/login/page.tsx
app/[locale]/(customer)/account/page.tsx
app/[locale]/(customer)/cart/page.tsx
app/[locale]/(customer)/checkout/page.tsx
app/[locale]/(customer)/orders/[id]/page.tsx
app/[locale]/(artist)/dashboard/page.tsx
app/[locale]/(admin)/...
```

Public discovery, artwork, artist, and metadata-heavy pages are server-oriented for SEO and initial performance. Cart controls, checkout, account forms, filters, and dashboards are client components only where interaction requires them. Route protection is UX; the API remains authoritative.

## Data and state

Server Components fetch public data through a server-safe API wrapper. Client components use the same typed client with an application cache selected during 6.1 implementation; no global store is required initially. Server state includes catalog, artist, cart, orders, identity, and discovery. React/local form state owns dialogs, filters, drafts, focus, and presentation preferences. Mutations use idempotency keys and reconcile with server responses; no client-calculated totals are authoritative.

## Authentication

The Next.js server boundary owns refresh-cookie interaction. Refresh credentials are Secure, HttpOnly, host-only, SameSite-appropriate cookies and are never exposed to browser JavaScript. Server requests attach access credentials from server-safe session state. Browser requests use a short-lived access context and route through a same-origin server boundary where needed. Handle expiry, logout, rotation, replay/revocation, and 401 recovery without putting tokens in URLs, localStorage, metadata, analytics, or logs.

## Localization and SEO

Supported locales are `ar` (RTL) and `en` (LTR), with English fallback and stable translation keys. Locale determines `lang`, `dir`, formatting, cache identity, metadata, canonical URL, and alternate links. Artwork/profile/category translations remain API content. Use locale-aware `Intl` formatting; ILS money is `amountMinor` rendered with `₪` and never recalculated in the UI.

Public routes provide localized titles, descriptions, canonical/alternate metadata, and safe structured data. Authenticated/private content is not publicly cached or indexed.

## Media, errors, and accessibility

Use authorized API media references with Next image optimization only where URL authorization and cache privacy are safe. Do not expose S3 credentials or private application evidence. Every route defines loading, empty, unavailable, validation, conflict, unauthorized, network, and server-error states using translated messages and the backend request ID.

Follow the brand accessibility contract: semantic landmarks, skip link, visible focus, keyboard operation, 44px touch targets where practical, WCAG AA contrast, meaningful alt text, reduced motion, 320px reflow, 400% zoom, and first-class RTL testing.

## Environment and deployment

Only public API base/configuration may reach client bundles. Server-only secrets remain server environment variables. Use independently deployable web build/runtime configuration and separate preview/production API origins. Logging must redact tokens, addresses, private media, and payment data.

## Planned web structure

```text
apps/web/
  app/[locale]/...
  src/features/{catalog,search,artist,cart,checkout,orders,account,admin}/
  src/components/{ui,layout,feedback}/
  src/lib/{api,auth,i18n,formatting,routing,config}/
  src/styles/
```

Web components are not imported by mobile.
