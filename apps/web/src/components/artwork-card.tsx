import { formatIls } from '@fannan/api-contracts';
import type { ArtworkCard } from '../lib/catalog';
import type { Copy, Locale } from '../lib/i18n';

/**
 * One artwork, one link: the title link is stretched over the whole card (see .artwork-link::after), so keyboard and
 * screen-reader users meet a single, clearly named link per card. The detail route itself ships in Phase 6.4.
 * Plain <img>: media URLs are short-lived presigned URLs that are not allow-listed for next/image.
 */
export function ArtworkCardItem({ item, locale, copy }: { item: ArtworkCard; locale: Locale; copy: Copy }) {
  return (
    <li>
      <article className="artwork-card">
        <div className="artwork-image">
          {item.image
            ? <img src={item.image.url} alt={item.image.alt || item.title} width={400} height={460} loading="lazy" decoding="async" />
            : <span className="artwork-image__missing"><span aria-hidden="true">✦</span>{copy.artworkImageMissing}</span>}
        </div>
        <div className="artwork-meta">
          <h3 dir="auto"><a className="artwork-link" href={`/${locale}/artworks/${encodeURIComponent(item.id)}`}>{item.title}</a></h3>
          {item.artistName ? <p dir="auto">{item.artistName}</p> : <p aria-hidden="true" />}
          <strong>{item.price ? formatIls(item.price.amountMinor, locale) : copy.priceUnavailable}</strong>
          {item.available === undefined ? null
            : <span className={`availability availability--${item.available ? 'in' : 'out'}`}>{item.available ? copy.availableBadge : copy.soldBadge}</span>}
        </div>
      </article>
    </li>
  );
}
