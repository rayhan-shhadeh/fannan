# FANNAN \| فنّان --- Claude Code Handover

> Read this file before making changes. It consolidates prior project
> decisions and implementation reports so Claude Code can continue
> FANNAN.
>
> **Source-of-truth rule:** This is a handover, not proof of current
> repository state. Inspect the live repository, current docs, source
> code, Prisma schema/migrations, tests, generated OpenAPI, and
> `git status` before acting. If this file conflicts with verified code
> or a newer founder decision, stop, explain the conflict, and ask
> before changing a frozen decision. Update this file when verified
> status changes.

## 1. Product and vision

**FANNAN (فنّان)** is a Palestinian digital marketplace connecting
Palestinian artists and artisans with customers who want to discover and
buy their work. It is a marketplace, not merely an online gallery.

The idea originated when the founder wanted to buy a vase with a
distinctive Palestinian pattern/embroidery but could not find a suitable
place to buy it. The founder then recognized that many Palestinian
creators lacked a good digital place to present and sell their work.

Product experience: - Customers discover artwork, browse categories,
explore artists, and purchase eligible physical products. - Artists have
public profiles and display works, subject to approval and publication
rules. - Support unique one-off products and products with multiple
units. - Custom commissions were considered but are deferred from the
MVP. - Digital artwork purchasing is deferred until an appropriate
online payment method exists. Do not make digital items purchasable in
the MVP without explicit approval.

The product should communicate Palestinian identity, authentic
craftsmanship, modern technology, and trust. Avoid generic
tourism/souvenir-shop aesthetics and generic gallery framing.

### Product categories discussed

Paintings, ceramics, pottery, handmade art, digital art, jewelry, glass,
embroidery, soap, wool, wood, olive wood, textiles, leather, mosaic, and
stone.

This is a taxonomy reference, **not proof that every category is active
in the database**. Inspect actual category records/configuration. Never
invent category IDs.

## 2. Brand and design direction

Brand principles: - Contemporary Palestinian identity and
craftsmanship. - Artwork and makers are central. - Modern, trustworthy
digital commerce. - Avoid generic marketplace templates,
tourism/souvenir aesthetics, generic Arabic-calligraphy clichés, and
excessive decorative patterns. - Do not invent artist counts, sales,
testimonials, product listings, or other business claims.

Documented brand colors: - **FANNAN Blue:** primary structure, trust,
navigation, strong text. - **Heritage Green:** olive-land/heritage
accents. - **Creative Orange:** creative accent and calls to action. -
**Sandy Beige:** warm off-white/paper/stone atmosphere. - **Embroidery
Crimson (`#8C1D40` in `tokens.json`):** additional documented color
(earlier handovers called it "Deep Burgundy"; that name appears nowhere
in the repo). Tokens also include Fresh Mint `#BDE5C8`.

**Never guess color hex values.** Read the actual brand guidelines and
`packages/design-tokens`. Treat approved tokens as the source of truth.
Typography, spacing, breakpoints, sizing, elevation, radii, and
accessibility values are also documented there.

**Logo (founder-confirmed 2026-12-18):** the Arabic calligraphic فنّان
wordmark with the tatreez motif is the approved logo. Sources live in
`01_BRAND_GUIDELINES/Logo/` (1539x1022 opaque master, 613x407 transparent
preview, mono SVG trace; see its README). The web asset is
`apps/web/src/assets/brand/fannan-logo.png` (transparent preview, padding
trimmed, 369x274), rendered by `apps/web/src/components/brand-logo.tsx`.
Still open: a transparent high-resolution/vector colour master, a Latin
lockup for `/en`, and a square favicon mark. Never recolor, redraw, mirror or
re-proportion it. Never fabricate a logo or variant.

## 3. Technology and architecture

Approved stack: - Monorepo: pnpm workspaces. - Language: TypeScript. -
Backend: NestJS REST API. - Database: PostgreSQL. - ORM: Prisma. -
Cache/throttling: Redis. - Web: Next.js App Router. - Mobile: React
Native + Expo. - API contracts: TypeScript contracts generated from
NestJS OpenAPI. - Media: private S3-compatible storage. RustFS has been
used in tests; verify production storage configuration.

Previously planned repository areas (verify current tree): - `apps/api`
--- NestJS API. - `apps/web` --- Next.js web. - `apps/mobile` ---
Expo/React Native app. - `packages/design-tokens` --- shared
platform-neutral design tokens. - `packages/api-contracts` --- generated
API contracts and approved platform-neutral helpers.

### Web/mobile boundary --- frozen decision

Web and mobile **share** design tokens/foundations, API type
definitions/contracts, and only genuinely platform-neutral utilities.

They **do not share actual UI components**. Web UI belongs in
`apps/web`; React Native UI belongs in `apps/mobile`. Both clients
consume the same NestJS backend. Platform-specific rendering,
navigation, authentication, and storage remain separate.

Avoid unnecessary packages, circular dependencies, or a cross-platform
UI component library.

## 4. Frozen domain and MVP commerce rules

Do not change these without explicit founder approval.

### Accounts and artists

-   Registration creates customer capability only.
-   Artist onboarding/application is separate and subject to staff/admin
    approval.
-   Staff approval grants artist capability.
-   Artist profile publication is separate from artist approval.
-   A user may be both artist and customer and can purchase using
    customer capability.
-   Public artist discovery must include only approved artists with
    published/public profiles.
-   Never expose private applications, portfolio evidence, moderation
    notes, email addresses, or sensitive account data publicly.

### Catalog

-   Only published, eligible **physical** artwork is purchasable in the
    frozen commerce MVP.
-   Both unique inventory and multi-quantity inventory are supported.
-   Moderation/publication controls public visibility.
-   Hidden/unpublished artwork must not appear in public discovery or
    preview links.
-   Digital artwork purchasing is deferred.

### Cart, checkout, orders

-   Authentication is required before checkout. **No guest checkout.**
-   One artist per checkout. Mixed-artist carts are rejected; do not
    implement seller grouping or mixed-artist checkout.
-   Checkout creates one order, payment, and shipment under the frozen
    implementation contract.
-   COD is the only MVP payment method.
-   Checkout idempotency is required.
-   Inventory is decremented atomically at checkout.
-   Adding an item to cart does not reserve stock.
-   Buyer cancellation is allowed only while order and shipment are
    pending; inventory is restored exactly once.
-   Preserve current backend state transitions, ownership checks,
    inventory rules, cancellation, and idempotency semantics.

### Currency and money

-   ILS is the only supported currency.
-   Display the shekel symbol `₪`.
-   API money objects use integer minor units named **`amountMinor`**
    and `currency: "ILS"`.
-   **100 minor units = ₪1.00.** Display up to two decimal places as
    appropriate.
-   Do not use "agora/agorot" in UI copy or active contracts.
-   PostgreSQL/Prisma stores exact shekel amounts in existing
    `DECIMAL(15,2)` columns.
-   Backend arithmetic uses Prisma `Decimal`; never use JS
    floating-point arithmetic for money.
-   Frontend prices use the shared `formatIls(amountMinor, locale = 'en')`
    from `packages/api-contracts/src/index.ts` (ar-PS / en-IL `Intl`,
    2 decimals, throws `RangeError` on non-safe integers). The generated
    schema is `components['schemas']['Money']`.
-   COD orders are capped at 999 ILS (`COD_LIMIT_EXCEEDED`, 422;
    `apps/api/src/commerce/commerce.service.ts:65`).
-   Never reintroduce generic API `amount` fields. Older docs may
    contain stale examples; active implementation uses `amountMinor`.

### Shipping

Frozen local zones: `west_bank`, `jerusalem`, `lands_48`. Previously
documented defaults: 25, 50, 70 ILS respectively, hard-coded as
`Prisma.Decimal` in `apps/api/src/commerce/commerce.service.ts:10` and
used as the live quote values. These are **not verified production
carrier rates**. Do not display
or represent them as production shipping prices.

### Explicitly deferred from Phase 5

Offers/negotiation; accepted-offer stock reservation; mixed-artist
checkout; seller confirmation/timeout; production carrier
integrations/labels/live tracking/signed events; international
shipping/currency conversion; online payments/webhooks; COD
refusal/dispute/reconciliation; advanced order completion automation.

### Production-launch blockers (not frozen MVP acceptance failures)

1.  COD collection must be gated by approved delivery/carrier event or
    governed operational override.
2.  COD evidence needs immutable audit metadata, reviewer identity,
    timestamp, and reconciliation references.
3.  Seller fulfillment operations need defined ownership for shipment
    creation, dispatch, exceptions, and completion.
4.  Shipping zones/rates/provider events need reviewed production
    configuration and verification.
5.  Quote identity, cart/address binding, expiry, and stale-quote
    behavior need enforcement if required for launch.
6.  External clients must migrate from `amount` to `amountMinor`, or an
    approved compatibility alias/version must be provided.

Do not silently expand frontend work to solve these. Do not claim
production commerce is launch-ready.

## 5. Backend history (reported; verify in source)

### Authentication

Reported routes: `/api/v1/auth/register`, `/login`, `/refresh`,
`/logout`, `GET /api/v1/users/me`. - Argon2id password hashing. - Access
token lifetime 15 minutes. - Refresh rotation: 7-day idle, 30-day
maximum session. - Logout/reuse handling terminates session. - Web
refresh uses trusted Next.js server and Secure HttpOnly cookie; refresh
tokens must never reach browser JavaScript. - Mobile refresh tokens are
held in secure native storage. - Redis authentication throttling. -
Normalized non-deleted email uniqueness and 30-day hold were reported.

### Artist onboarding/catalog

Reported: artist application submission, admin queue/detail,
approve/reject/request information, private portfolio evidence, staff
grants artist capability, separate profile publication, seven-day
reapplication cooldown, artwork moderation, public Arabic/English
discovery, inventory, media, category, and PostgreSQL full-text/trigram
search.

### Cart/commerce

Reported: one cart/customer, idempotent cart writes, eligible physical
published artwork, no stock reservation on add, authenticated
single-artist COD checkout, atomic stock decrement, checkout
idempotency, cancellation with exactly-once stock restoration, shipment
events, and permission/evidence-protected COD collection.

Always inspect current NestJS controllers, DTOs, services, Prisma
schema, migrations, tests, and OpenAPI before client integration.
Historical reports are not a substitute for source code.

## 6. Phase 5 acceptance

**Phase 5 MVP acceptance: GO (2026-12-17), according to
`apps/api/PHASE_5_MVP_ACCEPTANCE.md`.** Test breakdown: `pnpm test` runs
19 unit tests (http 8, identity 4, artist 7); `test:db` 2;
`test:identity` 12; `artist.integration.test.ts` has 12 covering
artist/catalog/cart/commerce, selected by name pattern via `test:artist`,
`test:catalog`, `test:cart`, `test:commerce`. Integration tests need
`TEST_DATABASE_URL` and `TEST_REDIS_URL`.

Reported verification: - Post-normalization commerce integration: 2/2
passed. - Full database/identity/artist/catalog/cart regression: 25/25
passed. - API tests: 19/19 passed. - Seven migrations deployed from an
empty database; schema up to date. - `amountMinor` assertions passed for
catalog, cart, quote, order, shipping, and COD payment. - Cancellation
and exactly-once stock release passed. - Prisma validation, lint,
typecheck, and build passed.

Docker integration tests used an isolated Compose project that was
removed after testing. Treat these as historical reported results; rerun
relevant tests after code changes.

## 7. Frontend architecture and phase status

### Phase 6.0 --- architecture documentation: reported GO

Created: - `apps/web/WEB_ARCHITECTURE.md` -
`apps/mobile/MOBILE_ARCHITECTURE.md` -
`packages/FRONTEND_SHARED_ARCHITECTURE.md` -
`packages/API_CONTRACTS_ARCHITECTURE.md` -
`packages/DESIGN_SYSTEM_ARCHITECTURE.md` -
`PHASE_6_IMPLEMENTATION_PLAN.md`

Documents Next.js App Router, Expo Router,
web-cookie/native-secure-storage auth boundaries, OpenAPI generation,
`amountMinor`/ILS, Arabic RTL and English LTR, state management, media,
SEO, caching, retries, idempotency, and phase sequencing.

Legacy-document drift identified: - Older API spec examples use generic
`amount`; active implementation uses `amountMinor`. - Older API docs
mention guest checkout; frozen Phase 5 requires authentication. Do not
silently rewrite historical docs. Treat active code and frozen
acceptance contract as authoritative; record/document drift
deliberately.

### Phase 6.1 --- web foundation/shared packages: reported complete

-   Next.js App Router foundation in `apps/web`.
-   Locale routes `/ar` and `/en`; document language/direction handling.
-   Global styles, metadata, skip link, structural shell.
-   `packages/design-tokens` with portable JSON and TypeScript exports.
-   `packages/api-contracts` with reproducible TypeScript generation
    from NestJS OpenAPI `/api/v1/docs-json`.
-   `amountMinor`/ILS contract and shared `formatIls()`.
-   Workspace dependencies/lockfile updates and token/contract
    validation scripts.

Reported checks passed: install; API lint/typecheck/build; web
lint/typecheck/production build; contract typecheck; token typecheck;
runtime `/ar` and `/en` direction checks. No marketplace pages, auth
screens, mobile screens, backend behavior, schema, or migrations were
part of 6.1.

**Verified gaps versus the 6.1 plan:** no `loading.tsx`, `error.tsx` or
`not-found.tsx`; no fonts loaded (`next/font`/`@font-face` absent, so
pages fall back to Tahoma/Arial); `apps/web` lists `@fannan/design-tokens`
in `transpilePackages` but never imports it (hex values are duplicated in
`globals.css`); no API client adapter (`packages/api-client` from
`FRONTEND_SHARED_ARCHITECTURE.md` does not exist); no a11y/e2e tooling;
no canonical/hreflang metadata; `Artwork` and `Category` web types are
handwritten because the OpenAPI snapshot has no response schema for
`/products` or `/categories`.

### Phase 6.2 --- homepage/navigation: reported complete

Implemented: - Localized homepage `/ar`, `/en`. - Header, locale
switcher, section navigation, non-functional account/cart
placeholders. - Hero, category discovery, featured artwork, artist
discovery state, footer. - RTL/LTR layout, logical spacing, visible
keyboard focus, semantic landmarks, alt text, reduced-motion support.

Reported endpoints: -
`GET /api/v1/products?locale={ar|en}&limit=4&sort=newest` -
`GET /api/v1/categories?locale={ar|en}&limit=6`

Prices use generated `Money` contract and
`formatIls(amountMinor, locale)`.

Limitations in Phase 6.2 report: 1. No public artist-list endpoint;
artist section shows translated unavailable state. 2. Category cards use
presentation-only fallback taxonomy examples rather than actual category
records/IDs. 3. No approved logo asset found; text wordmark treatment
used. 4. Visual browser/device and automated screen-reader audits remain
outstanding.

Reported checks passed: - `pnpm install` -
`pnpm --filter @fannan/web lint` -
`pnpm --filter @fannan/web typecheck` -
`pnpm --filter @fannan/web build` -
`pnpm --filter @fannan/api-contracts check` - Runtime `/ar` and `/en`
checks with correct `lang`/`dir` and localized sections.

### Phase 6.2.1 remediation --- IMPLEMENTED 2026-12-18, awaiting founder acceptance (see apps/web/PHASE_6_2_1_COMPLETION_REPORT.md)

Founder explicitly requested that all four Phase 6.2 limitations be
fixed **before Phase 6.3**. A plan/prompt was prepared, but no
completion report has been provided yet.

1.  **Public artist discovery API:** inspect artist model, publication
    rules, existing public profile routes and conventions. If
    appropriate, add a paginated public endpoint (an example considered
    was `GET /api/v1/artists?locale=ar&limit=8`, but use actual
    conventions). Return only approved artists with published/public
    profiles and safe localized fields. Never expose application
    records, private evidence, email, internal moderation or sensitive
    account data. Add validation/tests/Swagger and regenerate API
    contracts. Do not create another approval workflow.
2.  **Real category data:** investigate why the homepage does not use
    the existing category endpoint. Determine whether records are
    missing/inactive or frontend mapping/integration is wrong. Use real
    backend category records and IDs. If records are absent, use the
    existing seed/admin mechanism and approved taxonomy without
    duplicates. Remove production presentation-only fallback categories.
3.  **Official logo:** search repository/docs for approved asset.
    Integrate only an approved asset, preserving proportions/colors and
    accessible text. If absent, ask founder for source file or approval
    for a new design. Founder has not yet supplied a logo file in known
    conversation context.
4.  **Browser/responsive/accessibility QA:** use existing browser tools
    or Playwright if justified; axe-core if suitable. Test `/ar` and
    `/en` at 1440px desktop, 768px tablet, 390px mobile. Check header,
    hero, categories, artwork, artist state, footer, locale switching,
    RTL/LTR, overflow, images, loading/empty/error states, keyboard,
    focus, landmarks, headings, alt text, contrast, reduced motion.
    Provide a manual NVDA-on-Windows checklist. Never claim manual
    screen-reader testing unless actually performed.

Keep remediation scoped. Do not alter Phase 5 rules, unrelated
authentication/moderation, or introduce unrelated features. Avoid schema
changes unless demonstrably necessary; explain why.

#### Phase 6.2.1 audit findings (2026-12-18; root causes below were then fixed, see the completion report)

Method: static source audit with an independent verification pass.
**Nothing was run**: no API, no web server, no browser. Items marked
*inference* are unproven.

**1. Artist list: root cause = the endpoint was never built.**
`GET /api/v1/artists/:id` is the only public artist read
(`artist.controller.ts:119-125`). `GET /search?type=artist` needs `q` of
2+ characters, so it cannot list. `06_API_Specification/6.4 Artists API.md:12`
already specs `GET /artists`. No schema change needed:
`ArtistProfile.verificationStatus='approved'` + `publishedAt` not null +
user active/not deleted/artist capability is already implemented as
`eligibleArtist` (`catalog/catalog.shared.ts:6-9`) and inline in
`ArtistService.publicProfile` (`artist.service.ts:230-239`).
Artist profiles have **no translations** (single-language displayName,
publicBio, location), so a `locale` param would do nothing, and the global
`ValidationPipe` (whitelist + forbidNonWhitelisted) rejects undeclared
params with 422. Plan: `@Get()` on `ArtistController`, `PageDto`
pagination (limit 1-100, opaque keyset cursor, `{data, pagination}`),
order `publishedAt desc, publicId desc`, items mapped through the existing
`profileView()` allow-list, `PublicArtistPageDto` for Swagger, regenerate
contracts, then web card list. Test caveats: assert membership across
pages (shared DB, no exact counts); `artist_public` is 120/IP, so walk
with `limit=100` or override `AUTH_RATE_ARTIST_PUBLIC_IP` in the test.
`avatarMediaId` is always null, so cards are text-only.

**2. Categories: root cause = frontend design, plus an unrunnable local
environment. Data is not missing.** Migration `20261123000200` seeds 5
active root categories with Arabic translations (`cat_traditional-crafts`,
`cat_modern-art`, `cat_digital-art`, `cat_photography`,
`cat_textile-design`). `catalog.ts` calls the right endpoint. But
`CategorySection` (`homepage-sections.tsx:8`) replaces both `null`
(fetch failed) and `[]` (empty) with hard-coded labels from `i18n.ts:8,12`
(Paintings/Sculpture/Digital art) that match neither the seed nor the
approved taxonomy and are unlabeled, so failures were invisible. Likely
reason the API was unreachable (*inference*): no `.env` files exist, no
FANNAN containers run, the identity config is absent (without `AUTH_*`
keys `CatalogModule` is not loaded, so `/categories` 404s), Redis is
required even for public reads (fails closed with 503), and API and
`next dev` both default to port 3000. Also: real cards link to
non-existent `#category-<id>` anchors; `.category-card--N` styles cover
only cards 2-3. Plan: delete `categoryFallback`, pass the whole
`{data}|null` result, render translated unavailable/empty states like
`FeaturedArtwork`, make cards non-links until 6.3 (remove the ↗ and hover
lift). A new taxonomy needs founder-approved names and Arabic labels and
must be a NEW migration (never edit an applied one; retire with
`active=false`, never delete; `public_id = 'cat_' || slug`). Do not copy
the SQL in `4.8 Seed Data.md` (fixed UUIDs, nonexistent `description`
column). Digital Art is seeded active but checkout rejects non-physical
items: founder decides browse-only vs hidden.

**3. Logo:** see section 2. Root cause = the file was added after the
report was written, with nothing marking it approved. Blocked on founder
confirmation; the asset is crop-able (transparent, ~361x266 px content,
fine for a header at <=48 px tall) but unfit for favicon or large use.

**4. QA: root cause = never set up.** No Playwright, axe, jest or vitest
anywhere; no browser cached (Edge is installed, so Playwright can use
`channel: 'msedge'`); NVDA is not installed. Server-side fetches cannot
be intercepted by `page.route`, so data states need a fixture API, an
empty DB, or an unreachable API URL. The homepage is prerendered
(`generateStaticParams` + `revalidate: 60`), so a build with the API down
bakes in the unavailable state. Static defects already identified:
- `role="img" aria-label=""` on decorative hero art (`homepage-sections.tsx:5`); empty-state ✦ not `aria-hidden`.
- Account/Cart are focusable `<a href="#account|#cart" aria-disabled>` (`site-header.tsx:11`), hidden under 48rem.
- Locale switcher link text lacks `lang`; drops hash/path.
- Skip link z-index equals the sticky header's (likely hidden behind it); no `:focus-visible` ring; no `scroll-margin-top` under the sticky header. No `--color-focus-ring` token exists.
- Contrast: primary CTA white on `#E67E22` = 2.85:1; `.eyebrow` `#6B8E23` on `#F5EFE4` = 3.32:1; white on green card = 3.81:1 (and brand says green is accent-only).
- Arabic gets `text-transform`/letter-spacing (`.eyebrow`, `.hero h1` -.04em); scope to `:lang(en)`.
- Touch targets below the 44 px token (`tokens.json:30`); 768 px gets the mobile layout (`max-width: 48rem` is inclusive).
- Plain `<img>` without width/height/lazy/onError; presigned media URLs expire in 120 s while ISR holds HTML 60 s+.
- One media failure makes `GET /products` return 503 (S3 missing), so the whole artwork list shows unavailable.
- No `getJson` timeout; `formatIls` throws on a bad amount and there is no `error.tsx`.
- Footer repeats `footerDescription` twice; duplicate `.eyebrow` CSS rule.
Recommended tooling (needs founder approval, lockfile change):
`@playwright/test` + `@axe-core/playwright` as `apps/web` devDependencies,
justified by NFR-MAINT-003 and MKT-TEST-003 (E2E + a11y in CI) and reused
in 6.8. Matrix: ar/en x 1440/768/390 (+320) x populated/empty/unavailable.
Manual NVDA checklist must be run by a human; never claim it was done.

**Founder decisions blocking 6.2.1** (do not default any of them):
1. Is `packages/fannan-fp-logo-removebg-preview.png` the approved logo? Is there a higher-res/vector master, Latin lockup, favicon mark? May whitespace be trimmed?
2. Homepage categories: keep the 5 seeded, or approve a new taxonomy (names, Arabic labels, root/child)? Digital Art visibility?
3. Artist list: all approved+published artists or only those with artworks? Newest-first order OK (cursor exposes publish time, same as artist search)? Cards unlinked until 6.4? Full public profile shape or a smaller summary?
4. Approve the Playwright + axe devDependencies and Edge-only browsers?
5. Color fixes for the CTA (2.85:1), green card, and eyebrow text.
6. Account/Cart placeholders: remove or keep as non-interactive text?
7. Port plan: move web dev to 3001 (recommended) or change the API default?
8. Remove tracked `apps/web/.next/**`, `tsconfig.tsbuildinfo`, `debug.log` from git? Add category/OpenAPI response schemas to the contract?

### Phase 6.3 --- planned, NOT STARTED

After Phase 6.2.1 is reviewed and accepted, build localized artwork
discovery: - Suggested routes `/ar/artworks` and `/en/artworks`. -
Search using actual verified backend capabilities. - Category filtering
with real category IDs/data. - Only filters actually supported by
backend. - Verified sorting and pagination. - Reusable cards with actual
artwork media/title, public artist information where available, ILS
price via `formatIls()`, and supported availability. - URL-persisted
search/filter/sort/page state; refresh and browser back/forward should
restore state. - Loading, empty, error states. - Responsive, accessible
RTL/LTR. - Prefer Server Components for initial data fetching; Client
Components only for interaction.

Do not implement artwork detail or artist profile detail pages in 6.3;
those belong to 6.4. Do not invent endpoints, query parameters, filters,
fields, IDs, products, or artists. Inspect backend first.

### Remaining web sequence

-   6.2.1 --- homepage completion and QA (immediate).
-   6.3 --- artwork discovery/search/filters/categories.
-   6.4 --- artwork details and artist profiles.
-   6.5 --- authentication and customer account.
-   6.6 --- cart and checkout.
-   6.7 --- orders and customer tracking.
-   6.8 --- responsive QA, accessibility, integration testing.

Mobile architecture is documented; mobile screens have not been reported
as implemented. Mobile should later consume shared tokens/contracts
while retaining native UI.

## 8. Security and engineering constraints

-   Never expose secrets, private media, refresh tokens, artist
    applications/evidence, moderation notes, or customer private
    information.
-   Public artist discovery must enforce approval and profile
    publication/visibility.
-   Web refresh tokens stay server-side using Secure HttpOnly cookies.
    Never use localStorage/sessionStorage or browser JS for refresh
    tokens.
-   Mobile uses secure native token storage per architecture.
-   Do not weaken auth, authorization, moderation, or ownership checks
    for UI convenience.
-   Do not invent endpoints, DTOs, parameters, enums, response fields,
    IDs, or business rules.
-   Prefer OpenAPI-generated contracts to duplicated handwritten client
    types.
-   Keep generated output separate from handwritten utilities.
-   Use `amountMinor`, exact money arithmetic, and shared formatting.
-   Never present test shipping rates as production prices.
-   Add dependencies only when justified; inspect existing packages
    first.
-   Preserve pnpm lockfile consistency.
-   Do not automatically begin the next phase after completing a phase.

## 9. Development workflow

Run commands from the monorepo root unless scripts/docs say otherwise.
Root scripts (`dev`, `lint`, `typecheck`, `build`, `test`, `test:db`) only
proxy to `@fannan/api`; use `--filter` for everything else.

``` bash
pnpm install
pnpm --filter @fannan/web dev|lint|typecheck|build
pnpm --filter @fannan/api-contracts check|generate
pnpm --filter @fannan/design-tokens check
pnpm --filter @fannan/api test        # 19 unit tests, no DB needed
```

**Local runtime prerequisites (none are set up on the current machine):**
- Copy `.env.example` to `.env` (Postgres/Redis; Compose maps 5433/6380) and `apps/api/.env.example` to `apps/api/.env`. Real `AUTH_ACCESS_KEY`, `AUTH_TOKEN_KEY`, `AUTH_WEB_BFF_KEY`, `DATABASE_URL`, `REDIS_URL` are required for catalog/cart/commerce modules to load. Never commit `.env`.
- `docker compose up -d` starts only Postgres 17 and Redis 7 (no object store). Run `pnpm --filter @fannan/api db:deploy`.
- **Port clash:** API `PORT` and `next dev` both default to 3000, and `apps/web/src/lib/catalog.ts:11` falls back to `http://127.0.0.1:3000/api/v1`. Set `FANNAN_PUBLIC_API_URL` (undocumented; no `apps/web/.env.example`) and run one side on another port, e.g. `next dev -p 3001`.
- Contract generation needs a running API with `SWAGGER_ENABLED=true`; it reads `FANNAN_OPENAPI_URL` (default `http://127.0.0.1:3000/api/v1/docs-json`) and writes `src/generated.ts` + `openapi.snapshot.json`. `check` is only `tsc --noEmit`; review the generated diff by hand.
- Unrelated `argo-*` Docker containers run on this machine. Never touch them.
- `next build` rewrites tracked files under `apps/web/.next` (see section 12).

The `--filter @fannan/web` flag runs the script in the web workspace
package. Reported local URLs: - Arabic: `http://localhost:3000/ar` -
English: `http://localhost:3000/en`

For backend integration tests, inspect environment/scripts first. Docker
Desktop's Linux engine was used for isolated PostgreSQL/Redis tests. Use
a unique Compose project name; never stop/delete unrelated Docker
projects or volumes. Clean up only resources created by your test.

Always report actual commands and results. Distinguish passed, failed,
skipped, and not run.

## 10. How Claude Code must operate

Act as a senior full-stack engineer continuing an existing product, not
as a greenfield code generator.

### Before work

1.  Read this file.
2.  Inspect `git status`, current branch, and uncommitted changes. Never
    overwrite founder work.
3.  Read the relevant phase plan and architecture docs.
4.  Inspect relevant source, API contracts, schema/migrations, and
    tests.
5.  State the intended scope and acceptance criteria.
6.  If a requirement conflicts with existing code or a frozen decision,
    stop and explain before changing it.

### During work

-   Make the smallest coherent change for the approved phase.
-   Preserve architecture and conventions.
-   Do not refactor unrelated code.
-   Prefer real API data; any dev fallback must be clearly labeled and
    never masquerade as production data.
-   Keep web/mobile UI separate.
-   Treat Arabic and English as first-class and test RTL/LTR.
-   Maintain accessibility/responsiveness.
-   Regenerate OpenAPI contracts after API schema changes.
-   Test privacy, authorization, validation, and edge cases.
-   Do not silently change Phase 5 commerce behavior.

### At completion

Provide: 1. What changed and why. 2. Files created/modified. 3. API
routes/contracts changed. 4. Schema/migration changes, if any. 5.
Dependencies added and justification. 6. Tests/commands actually run and
results. 7. Manual verification still required. 8. Limitations/risks. 9.
GO/NO-GO recommendation for the next phase.

Do not start the next phase without explicit founder approval.

## 11. Immediate instruction

**Phase 6.2.1 is implemented and awaiting founder acceptance. Do not start Phase 6.3 without explicit approval.**

Inspect the current repository and establish the root cause of the four
homepage limitations: artist endpoint, category data, logo asset, and
browser/accessibility QA. Implement a safe public artist endpoint only
if consistent with the existing domain model; connect actual category
records; integrate only an approved logo; complete browser and
accessibility QA. If no official logo exists, ask the founder for the
asset. Report what was and was not manually verified.

After Phase 6.2.1 is reviewed and accepted, wait for explicit approval
before Phase 6.3.

## 12. Verified repository map (2026-12-18, commit 61129aa)

Workspace: `pnpm@11.2.2`, Node `^22.12 || ^24`; `apps/*`, `packages/*`.

| Package | Notes |
|---|---|
| `@fannan/api` (apps/api) | NestJS 11, Prisma 7 (`adapter-pg`), ioredis, jose, argon2, AWS S3 SDK, sharp; ESM. Prefix `api/v1`; Swagger at `/api/v1/docs(-json)` only if `SWAGGER_ENABLED=true`. |
| `@fannan/web` (apps/web) | Next 15.5, React 19. Only `app/[locale]/layout.tsx` (root layout, `generateStaticParams` ar/en, `notFound` otherwise) and `page.tsx`. `/` redirects to `/en`. Key files: `src/lib/{catalog,i18n}.ts`, `src/components/{site-header,site-footer,homepage-sections}.tsx`, `src/styles/globals.css`. No `public/` dir. |
| `@fannan/api-contracts` | `src/index.ts` (hand-written: `Money`, `formatIls`, re-exports) + generated `src/generated.ts` (no `GET /artists` list yet). |
| `@fannan/design-tokens` | `tokens.json` + `src/index.ts`: color, typography, spacing, radius, breakpoint, accessibility (`minTouchTarget` 44). |
| `apps/mobile` | **Docs only** (`MOBILE_ARCHITECTURE.md`). No package.json, no Expo app. |

**API modules** (`apps/api/src`): artist, cart, catalog, commerce, database,
health, http, identity (+ gitignored Prisma `generated`). Catalog, Cart and
Commerce load only when identity config is present (`app.ts:35`).
Routes: `health` (live, ready); `auth` (register, login, refresh, logout);
`users/me`; `artists` (`me/*` evidence, applications, profile, publish;
public `GET :id`); `admin/artist-applications` (list, detail, approve,
reject, request-information); `artists/me/products` CRUD; `products` (browse,
`:id`, publish, hide, archive, availability); `media`; `admin/products`
(list, detail, moderate); `categories` (list: limit, cursor, locale,
parent-id; `:id`); `search` (requires `q`; `type=product|artist`;
suggestions; filters); `cart`; commerce (checkout quote/checkout, orders,
cancel, payments collect, shipping methods/quotes, shipment events).
Public reads are rate limited through Redis and **fail closed (503)**
without it: `catalog_read` 120/IP, `artist_public` 120/IP. All server-side
Next fetches share one IP bucket.

**Prisma:** 7 migrations (identity, artist_onboarding, marketplace_catalog
(also seeds 5 categories + 6 tags), commerce_cart, ils_currency,
commerce_orders, shipping_events). No Prisma seed script.

**Docs folders:** 00 overview; 01 brand (10 files); 03 product requirements
(19); 04 domain/database (9); 05 system architecture (16; tracked under
two case-variant paths, `05_System_Architecture` and
`05_SYSTEM_ARCHITECTURE`); 06 API spec (18; historical, still uses
`amount` and guest checkout). No `02_`; 07-12 are empty. API-side
contracts and acceptance reports live in `apps/api/*.md`
(IDENTITY, ARTIST_ONBOARDING, COMMERCE contracts, PHASE_4/5 reports).
`BACKEND_MASTER_PROMPT.md` is the historical original backend prompt
(doc authority order 03 > 04 > 05 > 06).

**Repository hygiene (founder decision needed; do not fix silently):**
- `apps/web/.next/**` (44 files, ~28.7 MB incl. preview signing keys) and `apps/web/tsconfig.tsbuildinfo` are tracked despite `.gitignore`; every build dirties them.
- `debug.log` is tracked (one Chromium crash line) and not ignored.
- `README.md` is stale (mentions `packages/api-contract`, `i18n`, `config`; lists 4 of 7 migrations; tells you to `pnpm dev`, which starts the API on port 3000).
- `packages/fannan-fp-logo-removebg-preview.png` sits at the workspace root, outside any package.

------------------------------------------------------------------------

**Project:** FANNAN \| فنّان\
**Market/context:** Palestinian artists, artisans, and customers.\
**Reported status:** Phase 5 MVP GO; Phases 6.0, 6.1, and 6.2 reported
complete; Phase 6.2.1 has been **implemented** (founder decisions
received 2026-12-18; see `apps/web/PHASE_6_2_1_COMPLETION_REPORT.md`) and
awaits acceptance; Phase 6.3 is planned but not started.
