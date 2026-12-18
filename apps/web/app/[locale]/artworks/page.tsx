import type { Metadata } from 'next';
import { CollectionNav, DiscoveryForm, DiscoveryHeader, DiscoveryResults } from '../../../src/components/artwork-discovery';
import { SiteFooter } from '../../../src/components/site-footer';
import { SiteHeader } from '../../../src/components/site-header';
import { artworkQueryString, getArtworkPage, getDiscoveryFilters, parseArtworkQuery } from '../../../src/lib/catalog';
import { resolveLocale, translations } from '../../../src/lib/i18n';

type Props = Readonly<{ params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }>;

export async function generateMetadata({ params }: Pick<Props, 'params'>): Promise<Metadata> {
  const locale = resolveLocale((await params).locale);
  return { title: translations[locale].artworksTitle, description: translations[locale].artworksIntro };
}

export default async function ArtworksPage({ params, searchParams }: Props) {
  const locale = resolveLocale((await params).locale);
  const copy = translations[locale];
  const query = parseArtworkQuery(await searchParams);
  // A too-short search is not sent to the API (it requires 2+ characters); the form explains why instead.
  const [filters, results] = await Promise.all([getDiscoveryFilters(locale), getArtworkPage(locale, query)]);
  const other = locale === 'ar' ? 'en' : 'ar';
  // Cursors are bound to the locale they were issued for, so switching language restarts at the first page.
  const switchHref = `/${other}/artworks${artworkQueryString(query)}`;
  return (
    <>
      <SiteHeader locale={locale} copy={copy} switchHref={switchHref} current="artwork" />
      <main id="main" tabIndex={-1} className="discovery">
        <DiscoveryHeader copy={copy} />
        <CollectionNav locale={locale} copy={copy} query={query} filters={filters} />
        <DiscoveryForm locale={locale} copy={copy} query={query} filters={filters} />
        <section className="discovery-results" aria-labelledby="results-title">
          <h2 id="results-title" className="visually-hidden">{copy.resultsLabel}</h2>
          <DiscoveryResults locale={locale} copy={copy} query={query} results={results} />
        </section>
      </main>
      <SiteFooter locale={locale} copy={copy} />
    </>
  );
}
