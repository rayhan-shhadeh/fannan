import { formatIls } from '@fannan/api-contracts';
import type { Artwork, Category, PublicArtistPage } from '../lib/catalog';
import type { Copy, Locale } from '../lib/i18n';

/**
 * Data states used by every section: `null` = the request failed (show "unavailable"),
 * an empty list = nothing published yet (show a curator-voice empty state). Never render invented data.
 */
function StateMessage({ children }: { children: string }) {
  return <div className="empty-state"><span className="empty-state__mark" aria-hidden="true">✦</span><p>{children}</p></div>;
}

export function Hero({ copy }: { copy: Copy }) {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-copy">
        <p className="eyebrow">{copy.heroKicker}</p>
        <h1 id="hero-title">{copy.heroTitle}</h1>
        <p className="hero-description">{copy.heroDescription}</p>
        <div className="hero-actions">
          <a className="button button--primary" href="#artwork">{copy.exploreArtwork}</a>
          <a className="button button--secondary" href="#artists">{copy.meetArtists}</a>
        </div>
      </div>
      <div className="hero-art" aria-hidden="true"><span className="hero-art__sun" /><span className="hero-art__arch" /><span className="hero-art__line" /></div>
    </section>
  );
}

// Collections are real catalog categories. They are not links yet: the collection listing arrives with Phase 6.3,
// and a card that looks interactive but goes nowhere would break "the user should never wonder what to click".
export function CategorySection({ copy, result }: { copy: Copy; result: { data: Category[] } | null }) {
  const items = result?.data ?? [];
  return (
    <section id="categories" className="content-section" aria-labelledby="categories-title">
      <div className="section-heading">
        <div><p className="eyebrow">{copy.categories}</p><h2 id="categories-title">{copy.categoriesTitle}</h2></div>
        <p>{copy.categoriesDescription}</p>
      </div>
      {items.length
        ? <ul className="category-grid">{items.map((category) => <li className="category-card" key={category.id}>{category.name}</li>)}</ul>
        : <StateMessage>{result ? copy.emptyCategories ?? '' : copy.unavailable ?? ''}</StateMessage>}
    </section>
  );
}

export function FeaturedArtwork({ copy, locale, result }: { copy: Copy; locale: Locale; result: { data: Artwork[] } | null }) {
  const items = result?.data ?? [];
  return (
    <section id="artwork" className="content-section" aria-labelledby="artwork-title">
      <div className="section-heading">
        <div><p className="eyebrow">{copy.artwork}</p><h2 id="artwork-title">{copy.featuredTitle}</h2></div>
        <p>{copy.featuredDescription}</p>
      </div>
      {items.length ? (
        <ul className="artwork-grid">
          {items.map((item) => (
            <li key={item.id}>
              <article className="artwork-card">
                <div className="artwork-image">
                  {/* Plain <img>: media URLs are short-lived presigned URLs that are not allow-listed for next/image. */}
                  {item.media?.[0]?.url
                    ? <img src={item.media[0].url} alt={item.media[0].alt || item.title} width={400} height={460} loading="lazy" decoding="async" />
                    : <span aria-hidden="true">F</span>}
                </div>
                <div className="artwork-meta">
                  <h3>{item.title}</h3>
                  <p>{item.artist?.displayName}</p>
                  <strong>{item.price ? formatIls(item.price.amountMinor, locale) : copy.priceUnavailable}</strong>
                </div>
              </article>
            </li>
          ))}
        </ul>
      ) : <StateMessage>{result ? copy.emptyArtwork ?? '' : copy.unavailable ?? ''}</StateMessage>}
    </section>
  );
}

// Artists are approved, published profiles from GET /artists. Profiles are single-language, so names are isolated with
// dir="auto"; there is no avatar yet, so the monogram is decorative. Cards link to profiles in Phase 6.4.
export function ArtistsSection({ copy, result }: { copy: Copy; result: PublicArtistPage | null }) {
  const items = result?.data ?? [];
  return (
    <section id="artists" className="artists-section" aria-labelledby="artists-title">
      <div className="artists-intro">
        <p className="eyebrow">{copy.artists}</p>
        <h2 id="artists-title">{copy.artistsTitle}</h2>
        <p>{copy.artistsDescription}</p>
      </div>
      {items.length ? (
        <ul className="artist-grid">
          {items.map((artist) => (
            <li key={artist.id}>
              <article className="artist-card">
                <span className="artist-card__monogram" aria-hidden="true">{Array.from(artist.displayName)[0] ?? ''}</span>
                <h3 dir="auto">{artist.displayName}</h3>
                {artist.location ? <p className="artist-card__location" dir="auto">{artist.location}</p> : null}
                {artist.statement ? <p className="artist-card__statement" dir="auto">{artist.statement}</p> : null}
              </article>
            </li>
          ))}
        </ul>
      ) : <StateMessage>{result ? copy.emptyArtists ?? '' : copy.unavailable ?? ''}</StateMessage>}
    </section>
  );
}
