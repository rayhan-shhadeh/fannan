import { SiteFooter } from '../../src/components/site-footer';
import { SiteHeader } from '../../src/components/site-header';
import { ArtistsSection, CategorySection, FeaturedArtwork, Hero } from '../../src/components/homepage-sections';
import { getCategories, getFeaturedArtwork } from '../../src/lib/catalog';
import { locales, translations, type Locale } from '../../src/lib/i18n';

export default async function HomePage({ params }: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale: rawLocale } = await params;
  const locale = locales.includes(rawLocale as Locale) ? rawLocale as Locale : 'en';
  const copy = translations[locale];
  const [artwork, categories] = await Promise.all([getFeaturedArtwork(locale), getCategories(locale)]);
  return <><SiteHeader locale={locale} copy={copy} /><main id="main"><Hero copy={copy} /><CategorySection copy={copy} categories={categories?.data ?? null} /><FeaturedArtwork copy={copy} locale={locale} result={artwork} /><ArtistsSection copy={copy} /></main><SiteFooter locale={locale} copy={copy} /></>;
}
