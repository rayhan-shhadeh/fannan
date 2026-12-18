# Phase 6.3 — Artwork Discovery: Completion Report

Status: implemented, uncommitted, awaiting founder acceptance. Phase 6.4 is not started.

## 1. Routes
- `/ar/artworks`, `/en/artworks` — Server Component, state entirely in the URL.
- Homepage changes: hero CTA, "Artwork" nav item, a "View all artwork" link, and each collection card now link into discovery (`?category=<real id>`).
- Card links point to `/{locale}/artworks/{id}`. **That route does not exist until Phase 6.4 and currently returns 404.**

## 2. Components (all in `apps/web`)
`artwork-card.tsx` (reusable card, also used by the homepage), `artwork-discovery.tsx` (intro, collection nav, search/filter form, results, pager), `app/[locale]/artworks/{page,loading}.tsx`. Header takes `switchHref` so the language switch keeps state.

## 3. Backend endpoints and parameters actually used (verified in `apps/api/src/catalog`)
- `GET /products` — browse. `GET /search?q=` (type defaults to `product`) — text search.
- `GET /search/filters?locale=` — real categories and distinct mediums.
- Parameters: `locale`, `limit` (12), `cursor`, `sort`, `category-id`, `medium`, `availability`, `min-price`, `max-price`, `q` (2–120 chars).
- No backend change, no schema change, no new dependency in this phase.

## 4. Supported and unsupported capabilities
Implemented: search, category, availability (`in-stock`/`out-of-stock`), medium, price range, sort.
Not exposed, by decision: `kind` (digital is not purchasable in the MVP), `location`, `tag`, `artist-id` (no UI source for them yet).
Search items are slimmer than browse items (thumbnail, no stock), so the availability badge appears only where the API provides stock.

## 5. Sorting and pagination
Sorts `newest`, `price-asc`, `price-desc`; `relevance` only with a search (the API rejects it otherwise, so the page never sends it). Pagination is cursor-based; the API returns **no total count**, so the UI offers "Show more artwork" and "Back to the beginning", not page numbers. Cursors are bound to locale, sort and term, so changing any of them starts again at the first page.

## 6. URL state
`q`, `category`, `medium`, `availability`, `sort`, `minPrice`, `maxPrice`, `cursor`. Invalid values are dropped, never forwarded. Prices are whole shekels typed by the user, converted to integer minor units (×100) only when calling the API; no floating-point money. Refresh, back/forward and direct links restore state because it is server-rendered from the URL. The language switch keeps compatible filters and drops the locale-bound cursor.

## 7. Arabic / English
Full copy in both locales, logical CSS properties, `dir="auto"` on titles/artist names, price via `formatIls()`.

## 8. Tests
- Web lint and typecheck: pass.
- Browser suite (Edge via Playwright, desktop 1440, tablet 768, mobile 390, reflow 320; ar/en; populated/empty/error/unreachable): see the result recorded at the end of this file.
- Axe (WCAG 2.0/2.1/2.2 A and AA) runs on every discovery state.
- Fixture API only (`apps/web/e2e/fixture-api.mjs`, test-only, fictional data). Not run against the real backend: there is no object store locally, so `GET /products` returns 503 for artwork with media.

## 9. Files changed
New: `src/components/{artwork-card,artwork-discovery}.tsx`, `app/[locale]/artworks/{page,loading}.tsx`, `e2e/artworks.spec.ts`, this report.
Modified: `src/lib/{catalog,i18n}.ts`, `src/components/{site-header,homepage-sections}.tsx`, `app/[locale]/page.tsx`, `src/styles/globals.css`, `e2e/{fixture-api.mjs,run.mjs,homepage.spec.ts}`, `playwright.config.ts`.

## 10. Known limitations
- Card links 404 until 6.4.
- No debounced live search: a plain GET form was chosen deliberately (works without JavaScript, no wasted requests). Revisit if you want search-as-you-type.
- No result count and no page numbers (API limitation).
- Categories come from `/search/filters` (up to 100); only root-level display, no hierarchy UI.
- Medium names are free text from artists and are not translated.
- Presigned image URLs expire in 120 s while data is cached 60 s (carried over from 6.2.1).
- `loading.tsx` replaces the whole page, header included, while results load.
- No NVDA or real-device testing was performed.

## 11. Recommendation
GO for 6.4 once the browser-suite result below is clean and the founder accepts the "cards link to a not-yet-built route" behaviour.

## Browser-suite result (recorded)
`E2E_PORT_BASE=4420 pnpm --filter @fannan/web test:e2e` — **432 passed, 0 failed** (9.6 min): homepage (296) plus discovery (136) across desktop, tablet, mobile and 320px, ar/en, four API states. This is the first fully green run since the readiness-check fix in `e2e/run.mjs`, so the 6.2.1 desktop start-up failures are resolved too. Tested against the fixture API only, in Microsoft Edge.
Earlier in this phase the suite found two real problems, both fixed: the search form and its input shared one accessible name, and card focus rings/tap targets belong to the whole card (tests now measure the card).
