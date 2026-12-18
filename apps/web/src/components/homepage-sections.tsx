import { formatIls } from '@fannan/api-contracts';
import type { Category, Artwork } from '../lib/catalog';
import type { Copy, Locale } from '../lib/i18n';

export function Hero({ copy }: { copy: Copy }) { return <section className="hero"><div className="hero-copy"><p className="eyebrow">{copy.heroKicker}</p><h1>{copy.heroTitle}</h1><p className="hero-description">{copy.heroDescription}</p><div className="hero-actions"><a className="button button--primary" href="#artwork">{copy.exploreArtwork}</a><a className="button button--secondary" href="#artists">{copy.meetArtists}</a></div></div><div className="hero-art" aria-label="" role="img"><span className="hero-art__sun" /><span className="hero-art__arch" /><span className="hero-art__line" /></div></section>; }

export function CategorySection({ copy, categories }: { copy: Copy; categories: Category[] | null }) {
  const items = categories?.length ? categories : (copy.categoryFallback as string[]).map((name) => ({ id: '', name, slug: '', childrenCount: 0 }));
  return <section id="categories" className="content-section"><div className="section-heading"><div><p className="eyebrow">{copy.categories}</p><h2>{copy.categoriesTitle}</h2></div><p>{copy.categoriesDescription}</p></div><div className="category-grid">{items.map((category, index) => <a className={`category-card category-card--${index + 1}`} href={category.id ? `#category-${category.id}` : '#artwork'} key={category.id || category.name}><span>{category.name}</span><span aria-hidden="true">↗</span></a>)}</div></section>;
}

export function FeaturedArtwork({ copy, locale, result }: { copy: Copy; locale: Locale; result: { data: Artwork[] } | null }) {
  const items = result?.data ?? [];
  return <section id="artwork" className="content-section"><div className="section-heading"><div><p className="eyebrow">{copy.artwork}</p><h2>{copy.featuredTitle}</h2></div><p>{copy.featuredDescription}</p></div>{items.length ? <div className="artwork-grid">{items.map((item) => <article className="artwork-card" key={item.id}><div className="artwork-image">{item.media?.[0]?.url ? <img src={item.media[0].url} alt={item.media[0].alt || item.title} /> : <span aria-hidden="true">F</span>}</div><div className="artwork-meta"><h3>{item.title}</h3><p>{item.artist?.displayName}</p><strong>{item.price ? formatIls(item.price.amountMinor, locale) : copy.priceUnavailable}</strong></div></article>)}</div> : <div className="empty-state"><span className="empty-state__mark">✦</span><p>{result ? copy.emptyArtwork : copy.unavailable}</p></div>}</section>;
}

export function ArtistsSection({ copy }: { copy: Copy }) { return <section id="artists" className="artists-section"><div><p className="eyebrow">{copy.artists}</p><h2>{copy.artistsTitle}</h2><p>{copy.artistsDescription}</p></div><div className="artist-unavailable"><span aria-hidden="true">✦</span><p>{copy.artistUnavailable}</p></div></section>; }
