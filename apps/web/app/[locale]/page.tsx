import { SiteFooter } from '../../src/components/site-footer';
import { SiteHeader } from '../../src/components/site-header';
import { ArtistsSection, CategorySection, FeaturedArtwork, Hero } from '../../src/components/homepage-sections';
import { getCategories, getFeaturedArtwork, getPublishedArtists } from '../../src/lib/catalog';
import { resolveLocale, translations } from '../../src/lib/i18n';

export default async function HomePage({ params }: Readonly<{ params: Promise<{ locale: string }> }>) {
  const locale = resolveLocale((await params).locale);
  const copy = translations[locale];
  const [artwork, categories, artists] = await Promise.all([getFeaturedArtwork(locale), getCategories(locale), getPublishedArtists()]);
  return (
    <>
      <SiteHeader locale={locale} copy={copy} />
      <main id="main" tabIndex={-1}>
        <Hero copy={copy} locale={locale} />
        <CategorySection copy={copy} locale={locale} result={categories} />
        <FeaturedArtwork copy={copy} locale={locale} result={artwork} />
        <ArtistsSection copy={copy} result={artists} />
      </main>
      <SiteFooter locale={locale} copy={copy} />
    </>
  );
}
