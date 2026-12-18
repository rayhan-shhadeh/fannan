import type { Locale, Copy } from '../lib/i18n';
import { BrandLogo } from './brand-logo';

export function SiteFooter({ locale, copy }: { locale: Locale; copy: Copy }) {
  const year = new Date().getFullYear();
  return (
    <footer className="site-footer">
      <div className="footer-grid">
        <div>
          <BrandLogo locale={locale} label={copy.logoLabel ?? 'FANNAN'} variant="footer" />
          <p>{copy.footerDescription}</p>
        </div>
        <nav aria-label={copy.footerNav}>
          <h2>{copy.footerExplore}</h2>
          <a href={`/${locale}#artwork`}>{copy.artwork}</a>
          <a href={`/${locale}#categories`}>{copy.categories}</a>
          <a href={`/${locale}#artists`}>{copy.artists}</a>
        </nav>
      </div>
      <div className="footer-bottom">
        <span>{(copy.copyright ?? '').replace('{year}', String(year))}</span>
        <span>{copy.currencyNote}</span>
      </div>
    </footer>
  );
}
