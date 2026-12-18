# Phase 6.2.1 Completion Report (2026-12-18)

Status: implemented, **not committed**, awaiting founder acceptance. Phase 6.3 not started.

## What changed
1. **Artist directory (API):** `GET /api/v1/artists?limit&cursor` returns approved, published, active artists only, newest published first, through the existing `profileView` allow-list (same fields as `GET /artists/:id`). No `locale` param: profiles are single-language and the API rejects unknown params. No schema change.
2. **Collections:** homepage now renders the 5 real seeded categories; invented fallback labels removed; failed fetch and empty result show different, honest messages. Cards are not links until Phase 6.3. Copy uses "Collections" per the brand naming guide.
3. **Logo:** founder-approved logo integrated (`brand-logo.tsx`, `src/assets/brand/fannan-logo.png`); sources in `01_BRAND_GUIDELINES/Logo/`.
4. **Accessibility/UX (from the brand guide):** primary button text `#1B1B1B` on orange (6.05:1, was 2.85:1); eyebrow in brand blue (9.92:1); green reduced to a small accent bar (no large green surfaces); orange no longer used decoratively; 3px blue focus ring; skip link above sticky header; scroll offset under sticky header; 44px touch targets; Arabic no longer uppercased/tracked; decorative art `aria-hidden`; `lang` on locale switch; Account/Cart placeholders removed until 6.5/6.6; localized error boundary; fetch timeout.
5. **Repo hygiene:** `apps/web/.next`, `tsconfig.tsbuildinfo`, `debug.log` untracked (staged deletions) and git-ignored.

## Files
API: `artist.controller.ts`, `artist.service.ts`, `dto.ts`, `test/artist.integration.test.ts`. Contracts: `generated.ts`, `openapi.snapshot.json` (additive). Web: `catalog.ts`, `i18n.ts`, `homepage-sections.tsx`, `site-header.tsx`, `site-footer.tsx`, `brand-logo.tsx`, `error.tsx`, `page.tsx`, `layout.tsx`, `globals.css`, `next.config.ts` (env `NEXT_DIST_DIR`), `e2e/*`, `playwright.config.ts`. Dependencies (approved): `@playwright/test`, `@axe-core/playwright` (apps/web devDependencies).

## Verified (actually run)
- API: typecheck, lint, build; `pnpm test` 19/19; `test:db` 2/2; `test:identity` 12/12; `test:artist` 13/13 (includes the new directory privacy test and the catalog/cart/commerce regressions).
- Contracts: regenerated from a live API; `check` passed.
- Live API: `/categories` returned the 5 seeded categories with Arabic names.
- Web: lint, typecheck, production build passed. Browser suite (Edge via Playwright; ar/en x 1440/768/390/320 x populated/empty/error/unreachable API; axe WCAG 2.2 AA, landmarks, headings, overflow, skip link, focus rings, sticky-header offset, touch targets, locale switch, reduced motion, forced colors): **296/296 passed** on the run before the final mobile-nav CSS tweak. A later full run showed 16 `networkidle` timeouts, all in the first (desktop) project right after server start (cold-start flake suspected, not proven); a confirming re-run was still in progress when this report was written. **Re-run `pnpm --filter @fannan/web test:e2e` before accepting.**
- Visual check of real-data pages (ar desktop, ar mobile) by screenshot.

## Not verified / manual
- **NVDA/screen reader: not performed** (NVDA not installed). Checklist: landmarks list; one h1 and heading order; skip link then main; logo read as "FANNAN — Home"/"فنّان — الرئيسية"; language switch voiced in the right language; no stray symbols in empty states; RTL reading order; Windows High Contrast.
- Populated **artwork with images** was tested only against a test-only fixture API (`e2e/fixture-api.mjs`), not the real backend: locally there is no object store, so `GET /products` returns 503 whenever published artwork has media, and the whole artwork section then shows "unavailable".
- No real device testing.

## Risks / open items
- Presigned media URLs expire in 120 s but the homepage is cached for 60 s with stale-while-revalidate, so old pages can show expired images. Choosing a fix (shorter cache vs no-store) trades against the shared 120/min `catalog_read` limit on the web server's single IP. Founder/backend decision.
- Prerendered pages built while the API is down bake in the "unavailable" state until the next revalidation.
- Fonts (Noto Kufi/Sans Arabic, DM Sans) are still not loaded; pages fall back to Tahoma/Arial. Needs a decision (next/font fetches from Google at build).
- Logo: transparent high-res/vector master, Latin lockup and favicon mark still missing. Favicon not added.
- Web does not yet import `@fannan/design-tokens`; CSS duplicates the brand hex values.
- Local setup is undocumented in code: no `.env` files, no `apps/web/.env.example`. API and `next dev` both default to port 3000 (left unchanged per founder; Next picks the next free port, but set `FANNAN_PUBLIC_API_URL` if needed).
- Test data from the integration run lived in a throwaway Docker database that has been removed.

## Recommendation
GO for 6.3 once you accept 6.2.1 and the e2e re-run is green. Do not start 6.3 without explicit approval.
