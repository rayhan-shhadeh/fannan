import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { formatIls } from '@fannan/api-contracts';
import { translations, type Locale } from '../src/lib/i18n';

// Four API states, each served by its own production build (see e2e/run.mjs).
const modes = ['populated', 'empty', 'error', 'unreachable'] as const;
type Mode = typeof modes[number];
const locales: Locale[] = ['ar', 'en'];
const base = (mode: Mode) => process.env[`WEB_${mode.toUpperCase()}`] ?? '';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function open(page: Page, mode: Mode, locale: Locale) {
  const response = await page.goto(`${base(mode)}/${locale}`);
  expect(response?.status()).toBe(200);
  await page.waitForLoadState('networkidle');
}

for (const mode of modes) {
  for (const locale of locales) {
    test.describe(`${mode} · ${locale}`, () => {
      const copy = translations[locale];

      test('document language, direction, landmarks, headings, no overflow', async ({ page }) => {
        await open(page, mode, locale);
        await expect(page.locator('html')).toHaveAttribute('lang', locale);
        await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
        await expect(page.locator('header')).toHaveCount(1);
        await expect(page.locator('main')).toHaveCount(1);
        await expect(page.locator('footer')).toHaveCount(1);
        await expect(page.getByRole('navigation', { name: copy.mainNav })).toHaveCount(1);
        await expect(page.getByRole('navigation', { name: copy.footerNav })).toHaveCount(1);
        await expect(page.locator('h1')).toHaveCount(1);
        const levels = await page.locator('h1, h2, h3').evaluateAll((nodes) => nodes.map((node) => Number(node.tagName[1])));
        levels.forEach((level, index) => { if (index > 0) expect(level - levels[index - 1]!).toBeLessThanOrEqual(1); });
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0);
        await expect(page.getByText('Sculpture')).toHaveCount(0);
        await expect(page.getByText('منحوتات')).toHaveCount(0);
      });

      test('axe: zero WCAG 2.2 AA violations', async ({ page }) => {
        await open(page, mode, locale);
        const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
        expect(violations.map(({ id, nodes }) => `${id} (${nodes.length}): ${nodes.map((node) => node.target.join(' ')).join(' | ')}`)).toEqual([]);
      });

      test('section content matches the API state and never shows invented data', async ({ page }) => {
        await open(page, mode, locale);
        const categories = page.locator('#categories');
        const artwork = page.locator('#artwork');
        const artists = page.locator('#artists');
        if (mode === 'populated') {
          await expect(categories.locator('li > a.category-card')).toHaveCount(5);
          // Each collection opens the discovery page filtered by its real category id.
          await expect(categories.locator('a.category-card').first()).toHaveAttribute('href', `/${locale}/artworks?category=cat_fixture-0`);
          await expect(artwork.locator('article.artwork-card')).toHaveCount(4);
          await expect(artists.locator('article.artist-card')).toHaveCount(8);
          // Fixture prices are integer minor units (12550 = ₪125.50); display must come from the shared formatter.
          await expect(artwork.locator('strong')).toHaveText([formatIls(12550, locale), formatIls(89900, locale), copy.priceUnavailable!, formatIls(4000, locale)]);
          await expect(artwork.getByText(copy.priceUnavailable!)).toHaveCount(1);
          const images = artwork.locator('img');
          await expect(images).toHaveCount(3);
          for (const image of await images.all()) {
            await expect(image).toHaveAttribute('alt', /.+/);
            await image.scrollIntoViewIfNeeded(); // images are loading="lazy"
            await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
          }
        } else {
          const [categoryText, artworkText, artistText] = mode === 'empty'
            ? [copy.emptyCategories, copy.emptyArtwork, copy.emptyArtists] : [copy.unavailable, copy.unavailable, copy.unavailable];
          await expect(categories.getByText(categoryText!)).toBeVisible();
          await expect(artwork.getByText(artworkText!)).toBeVisible();
          await expect(artists.getByText(artistText!)).toBeVisible();
          await expect(categories.locator('li')).toHaveCount(0);
        }
      });

      test('logo: approved asset, accessible name, loaded, not mirrored', async ({ page }) => {
        await open(page, mode, locale);
        const link = page.locator('header').getByRole('link', { name: copy.logoLabel! });
        await expect(link).toHaveAttribute('href', `/${locale}`);
        const image = link.locator('img');
        expect(await image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
        expect(await image.evaluate((node) => getComputedStyle(node).transform)).toBe('none');
        await expect(image).toHaveAttribute('alt', '');
      });

      test('keyboard: skip link is first, visible and not hidden; focus rings are visible; nothing sits under the sticky header', async ({ page }) => {
        await open(page, mode, locale);
        await page.keyboard.press('Tab');
        const skip = page.getByRole('link', { name: copy.skipToContent! });
        await expect(skip).toBeFocused();
        const box = (await skip.boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(0);
        const topmost = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className ?? '', { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        expect(topmost).toContain('skip-link');
        await page.keyboard.press('Enter');
        await expect(page.locator('main')).toBeFocused();

        await page.goto(`${base(mode)}/${locale}`);
        const count = await page.locator('a[href], button').count();
        for (let index = 0; index < count + 1; index++) {
          await page.keyboard.press('Tab');
          const info = await page.evaluate(() => {
            const active = document.activeElement as HTMLElement | null;
            if (!active || active === document.body) return null;
            const el = (active.classList.contains('artwork-link') ? active.closest('.artwork-card') : active) as HTMLElement;
            const style = getComputedStyle(el);
            const rect = active.getBoundingClientRect();
            const header = document.querySelector('header')!.getBoundingClientRect();
            const isHeader = !!el.closest('header') || el.classList.contains('skip-link'); // the skip link intentionally overlays the header
            return { outline: parseFloat(style.outlineWidth), outlineStyle: style.outlineStyle, name: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30), top: rect.top, headerBottom: header.bottom, isHeader };
          });
          if (!info) continue;
          expect(info.outlineStyle, `${info.name} focus outline style`).not.toBe('none');
          expect(info.outline, `${info.name} focus outline width`).toBeGreaterThanOrEqual(3);
          if (!info.isHeader) expect(info.top, `${info.name} must not sit under the sticky header`).toBeGreaterThanOrEqual(info.headerBottom - 1);
        }
      });

      test('in-page navigation lands below the sticky header', async ({ page }) => {
        await open(page, mode, locale);
        for (const [name, target] of [[copy.categories!, '#categories'], [copy.artists!, '#artists']] as const) {
          await page.getByRole('navigation', { name: copy.mainNav }).getByRole('link', { name }).click();
          await page.waitForTimeout(150);
          const { top, headerBottom } = await page.evaluate((selector) => ({
            top: document.querySelector(selector)!.getBoundingClientRect().top, headerBottom: document.querySelector('header')!.getBoundingClientRect().bottom,
          }), target);
          expect(top, `${target} top vs header bottom`).toBeGreaterThanOrEqual(headerBottom - 1);
        }
      });

      test('interactive targets are at least 44×44 CSS px (24px WCAG floor)', async ({ page }) => {
        await open(page, mode, locale);
        const small = await page.locator('header a, main a, footer a, main button').evaluateAll((nodes) => nodes
          .filter((node) => (node as HTMLElement).offsetParent !== null)
          .map((node) => { const rect = (node.classList.contains('artwork-link') ? node.closest('.artwork-card')! : node).getBoundingClientRect(); return { text: (node.textContent || node.getAttribute('aria-label') || '').trim().slice(0, 24), w: Math.round(rect.width), h: Math.round(rect.height) }; })
          .filter(({ w, h }) => w < 44 || h < 44));
        expect(small).toEqual([]);
      });

      test('locale switch keeps working and has the right language tag', async ({ page }) => {
        await open(page, mode, locale);
        const other: Locale = locale === 'ar' ? 'en' : 'ar';
        const switcher = page.locator('header .language-switch');
        await expect(switcher).toHaveAttribute('lang', other);
        await switcher.click();
        await expect(page).toHaveURL(new RegExp(`/${other}$`));
        await expect(page.locator('html')).toHaveAttribute('lang', other);
        await expect(page.locator('html')).toHaveAttribute('dir', other === 'ar' ? 'rtl' : 'ltr');
      });

      test('account and cart placeholders are gone until Phases 6.5/6.6', async ({ page }) => {
        await open(page, mode, locale);
        await expect(page.locator('[aria-disabled="true"]')).toHaveCount(0);
        await expect(page.locator('a[href="#account"], a[href="#cart"]')).toHaveCount(0);
      });
    });
  }
}

test('reduced motion is honoured and unknown locales 404', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, 'populated', 'en');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).not.toBe('smooth');
  const response = await page.goto(`${base('populated')}/fr`);
  expect(response?.status()).toBe(404);
});

test('forced-colors mode keeps focus visible and content readable', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await open(page, 'populated', 'en');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: translations.en.skipToContent! })).toBeFocused();
  await expect(page.locator('h1')).toBeVisible();
});
