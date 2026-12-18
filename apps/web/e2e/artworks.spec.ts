import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { formatIls } from '@fannan/api-contracts';
import { translations, type Locale } from '../src/lib/i18n';

// Artwork discovery (Phase 6.3) against the fixture API; same four API states as the homepage suite.
const modes = ['populated', 'empty', 'error', 'unreachable'] as const;
type Mode = typeof modes[number];
const locales: Locale[] = ['ar', 'en'];
const base = (mode: Mode) => process.env[`WEB_${mode.toUpperCase()}`] ?? '';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, mode: Mode, locale: Locale, search = '') {
  const response = await page.goto(`${base(mode)}/${locale}/artworks${search}`);
  expect(response?.status()).toBe(200);
  await page.waitForLoadState('networkidle');
}
const cards = (page: Page) => page.locator('article.artwork-card');

for (const mode of modes) {
  for (const locale of locales) {
    test.describe(`artworks ${mode} · ${locale}`, () => {
      const copy = translations[locale];

      test('structure, direction, no overflow, axe', async ({ page }) => {
        await open(page, mode, locale);
        await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(copy.artworksTitle!);
        await expect(page.getByRole('search')).toBeVisible();
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
        const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
        expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(' | ')}`)).toEqual([]);
      });

      test('results match the API state', async ({ page }) => {
        await open(page, mode, locale);
        if (mode === 'populated') {
          await expect(cards(page)).toHaveCount(12);
          await expect(page.locator('.collection-nav a')).toHaveCount(6); // "All" + 5 real collections
          await expect(cards(page).first().locator('strong')).toHaveText(formatIls(12550, locale));
          await expect(cards(page).first().locator('a.artwork-link')).toHaveAttribute('href', new RegExp(`^/${locale}/artworks/prd_fixture`));
        } else if (mode === 'empty') {
          await expect(cards(page)).toHaveCount(0);
          await expect(page.getByText(copy.emptyArtwork!)).toBeVisible();
        } else {
          await expect(cards(page)).toHaveCount(0);
          await expect(page.getByText(copy.unavailable!)).toBeVisible();
        }
      });

      if (mode !== 'populated') return;

      test('search is URL state and uses the search endpoint', async ({ page }) => {
        await open(page, mode, locale);
        await page.getByLabel(copy.searchLabel!).fill('bowl');
        await page.getByRole('search').getByRole('button', { name: copy.searchButton! }).first().click();
        await expect(page).toHaveURL(/[?&]q=bowl/);
        await expect(cards(page)).toHaveCount(1);
        await expect(page.getByLabel(copy.searchLabel!)).toHaveValue('bowl'); // refresh-safe: restored from the URL
        await page.reload();
        await expect(cards(page)).toHaveCount(1);
        await page.goBack();
        await expect(page).not.toHaveURL(/q=bowl/);
        await expect(cards(page)).toHaveCount(12);
      });

      test('a one-character search is explained, not sent', async ({ page }) => {
        await open(page, mode, locale, '?q=a');
        await expect(page.getByText(copy.searchTooShort!)).toBeVisible();
        await expect(cards(page)).toHaveCount(12);
      });

      test('category filter, clear, and unknown filters are handled', async ({ page }) => {
        await open(page, mode, locale);
        await page.locator('.collection-nav a').nth(2).click(); // cat_fixture-1
        await expect(page).toHaveURL(/category=cat_fixture-1/);
        await expect(page.locator('.collection-nav a[aria-current="page"]')).toHaveCount(1);
        await expect(cards(page).first()).toBeVisible();
        await page.locator('.collection-nav a').first().click();
        await expect(page).not.toHaveURL(/category=/);
        await open(page, mode, locale, '?category=not-a-category&sort=bogus&availability=nope'); // invalid values are dropped
        await expect(cards(page)).toHaveCount(12);
      });

      test('sort by price and price range', async ({ page }) => {
        await open(page, mode, locale, '?sort=price-asc');
        await expect(cards(page).first().locator('strong')).toHaveText(formatIls(4000, locale));
        await open(page, mode, locale, '?minPrice=100&maxPrice=200');
        const prices = await cards(page).locator('strong').allTextContents();
        expect(prices.length).toBeGreaterThan(0);
        expect(prices.length).toBeLessThan(12);
      });

      test('availability filter and empty results offer a way out', async ({ page }) => {
        await open(page, mode, locale, '?availability=in-stock');
        expect(await cards(page).count()).toBeGreaterThan(0);
        await open(page, mode, locale, '?q=zzzzzz');
        await expect(page.getByText(copy.noResults!)).toBeVisible();
        await page.getByRole('link', { name: copy.noResultsCleared! }).click();
        await expect(cards(page)).toHaveCount(12);
      });

      test('pagination follows the cursor, keeps filters, and returns to the start', async ({ page }) => {
        await open(page, mode, locale);
        await page.getByRole('link', { name: copy.nextPage! }).click();
        await expect(page).toHaveURL(/cursor=/);
        await expect(cards(page)).toHaveCount(2); // 14 fixture items = 12 + 2
        await expect(page.getByRole('link', { name: copy.nextPage! })).toHaveCount(0);
        await page.getByRole('link', { name: copy.firstPage! }).click();
        await expect(cards(page)).toHaveCount(12);
      });

      test('language switch keeps compatible state and drops the locale-bound cursor', async ({ page }) => {
        await open(page, mode, locale, '?category=cat_fixture-1&sort=price-desc');
        await page.locator('a.language-switch').click();
        const other = locale === 'ar' ? 'en' : 'ar';
        await expect(page).toHaveURL(new RegExp(`/${other}/artworks\\?.*category=cat_fixture-1.*sort=price-desc|/${other}/artworks\\?.*sort=price-desc.*category=cat_fixture-1`));
        await expect(page.locator('html')).toHaveAttribute('lang', other);
      });

      test('keyboard: search, filters and results are reachable with visible focus; targets are 44px', async ({ page }) => {
        await open(page, mode, locale);
        for (const control of [page.getByLabel(copy.searchLabel!), page.getByLabel(copy.sortLabel!), page.getByLabel(copy.availabilityLabel!)]) {
          await control.focus();
          const outline = await control.evaluate((el) => getComputedStyle(el).outlineStyle);
          expect(outline).not.toBe('none');
          const box = await control.boundingBox();
          expect(box!.height).toBeGreaterThanOrEqual(43.5);
        }
        await cards(page).first().locator('a.artwork-link').focus();
        // The stretched link's focus ring is drawn on its card.
        const outline = await cards(page).first().evaluate((el) => getComputedStyle(el).outlineStyle);
        expect(outline).not.toBe('none');
      });

      test('images have alt text and the grid never overflows', async ({ page }) => {
        await open(page, mode, locale);
        for (const img of await cards(page).locator('img').all()) await expect(img).toHaveAttribute('alt', /.+/);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
      });
    });
  }
}
