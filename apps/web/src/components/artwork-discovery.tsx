import type { ArtworkQuery, ArtworkResults, DiscoveryFilters } from '../lib/catalog';
import { artworkQueryString } from '../lib/catalog';
import type { Copy, Locale } from '../lib/i18n';
import { ArtworkCardItem } from './artwork-card';

// Everything here is server-rendered. State lives in the URL and the controls are a plain GET form, so search,
// filters, sorting, back/forward and refresh all work without client state (and without JavaScript).

function Message({ children, action }: { children: string; action?: { href: string; label: string } }) {
  return (
    <div className="empty-state">
      <span className="empty-state__mark" aria-hidden="true">✦</span>
      <p>{children}</p>
      {action ? <a className="button button--secondary" href={action.href}>{action.label}</a> : null}
    </div>
  );
}

export function DiscoveryHeader({ copy }: { copy: Copy }) {
  return (
    <section className="discovery-intro" aria-labelledby="discovery-title">
      <p className="eyebrow">{copy.artworksMeta}</p>
      <h1 id="discovery-title">{copy.artworksTitle}</h1>
      <p>{copy.artworksIntro}</p>
    </section>
  );
}

export function CollectionNav({ locale, copy, query, filters }: { locale: Locale; copy: Copy; query: ArtworkQuery; filters: DiscoveryFilters | null }) {
  const base = `/${locale}/artworks`;
  if (!filters?.categories.length) return null;
  return (
    <nav className="collection-nav" aria-label={copy.collectionsNav}>
      <ul>
        <li><a href={`${base}${artworkQueryString(query, { category: undefined })}`} aria-current={query.category ? undefined : 'page'}>{copy.allCollections}</a></li>
        {filters.categories.map((category) => (
          <li key={category.id}>
            <a href={`${base}${artworkQueryString(query, { category: category.id })}`} aria-current={query.category === category.id ? 'page' : undefined}>{category.name}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function DiscoveryForm({ locale, copy, query, filters }: { locale: Locale; copy: Copy; query: ArtworkQuery; filters: DiscoveryFilters | null }) {
  const sorts: Array<[string, string]> = [['newest', copy.sortNewest!], ['price-asc', copy.sortPriceAsc!], ['price-desc', copy.sortPriceDesc!]];
  if (query.q) sorts.unshift(['relevance', copy.sortRelevance!]);
  const activeSort = query.sort ?? (query.q ? 'relevance' : 'newest');
  const hasFilters = Boolean(query.q || query.category || query.medium || query.availability || query.minPrice || query.maxPrice || query.sort);
  return (
    <form className="discovery-form" action={`/${locale}/artworks`} method="get" role="search" aria-label={copy.searchRegion}>
      {query.category ? <input type="hidden" name="category" value={query.category} /> : null}
      <div className="field field--search">
        <label htmlFor="q">{copy.searchLabel}</label>
        <div className="search-row">
          <input id="q" name="q" type="search" defaultValue={query.q ?? ''} placeholder={copy.searchPlaceholder} maxLength={120} autoComplete="off" enterKeyHint="search"
            aria-describedby={query.searchTooShort ? 'q-hint' : undefined} aria-invalid={query.searchTooShort ? true : undefined} />
          <button className="button button--primary" type="submit">{copy.searchButton}</button>
        </div>
        {query.searchTooShort ? <p id="q-hint" className="field-hint" role="status">{copy.searchTooShort}</p> : null}
      </div>
      <fieldset className="discovery-filters">
        <legend>{copy.filtersTitle}</legend>
        <div className="field">
          <label htmlFor="sort">{copy.sortLabel}</label>
          <select id="sort" name="sort" defaultValue={activeSort}>{sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        </div>
        <div className="field">
          <label htmlFor="availability">{copy.availabilityLabel}</label>
          <select id="availability" name="availability" defaultValue={query.availability ?? ''}>
            <option value="">{copy.anyAvailability}</option><option value="in-stock">{copy.inStock}</option><option value="out-of-stock">{copy.outOfStock}</option>
          </select>
        </div>
        {filters?.mediums.length ? (
          <div className="field">
            <label htmlFor="medium">{copy.mediumLabel}</label>
            <select id="medium" name="medium" defaultValue={query.medium ?? ''}>
              <option value="">{copy.anyMedium}</option>{filters.mediums.map((medium) => <option key={medium} value={medium} dir="auto">{medium}</option>)}
            </select>
          </div>
        ) : null}
        <div className="field field--price">
          <span id="price-label">{copy.priceLabel}</span>
          <div role="group" aria-labelledby="price-label" className="price-row">
            <label className="visually-hidden" htmlFor="minPrice">{copy.minPrice}</label>
            <input id="minPrice" name="minPrice" type="number" inputMode="numeric" min={0} step={1} defaultValue={query.minPrice ?? ''} placeholder={copy.minPrice} />
            <label className="visually-hidden" htmlFor="maxPrice">{copy.maxPrice}</label>
            <input id="maxPrice" name="maxPrice" type="number" inputMode="numeric" min={0} step={1} defaultValue={query.maxPrice ?? ''} placeholder={copy.maxPrice} />
          </div>
        </div>
        <div className="discovery-actions">
          <button className="button button--primary" type="submit">{copy.applyFilters}</button>
          {hasFilters ? <a className="button button--secondary" href={`/${locale}/artworks`}>{copy.clearFilters}</a> : null}
        </div>
      </fieldset>
    </form>
  );
}

export function DiscoveryResults({ locale, copy, query, results }: { locale: Locale; copy: Copy; query: ArtworkQuery; results: ArtworkResults | null }) {
  const base = `/${locale}/artworks`;
  if (!results) return <Message action={{ href: `${base}${artworkQueryString(query, { cursor: undefined })}`, label: copy.errorRetry! }}>{copy.unavailable!}</Message>;
  if (!results.items.length) {
    return <Message action={query.cursor || artworkQueryString(query) ? { href: base, label: copy.noResultsCleared! } : undefined}>{artworkQueryString(query) ? copy.noResults! : copy.emptyArtwork!}</Message>;
  }
  return (
    <>
      <ul className="artwork-grid" aria-label={copy.resultsLabel}>
        {results.items.map((item) => <ArtworkCardItem key={item.id} item={item} locale={locale} copy={copy} />)}
      </ul>
      <nav className="pager" aria-label={copy.resultsLabel}>
        {query.cursor ? <a className="button button--secondary" href={`${base}${artworkQueryString(query, { cursor: undefined })}`}>{copy.firstPage}</a> : null}
        {results.hasMore && results.nextCursor ? <a className="button button--primary" rel="next" href={`${base}${artworkQueryString(query, { cursor: results.nextCursor })}`}>{copy.nextPage}</a> : null}
      </nav>
    </>
  );
}
