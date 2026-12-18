import Link from 'next/link';
import type { Locale, Copy } from '../lib/i18n';
import { BrandLogo } from './brand-logo';

// Account and cart are intentionally absent until authentication (6.5) and cart (6.6) exist:
// a control that does nothing makes users wonder what to click.
export function SiteHeader({ locale, copy, switchHref, current }: { locale: Locale; copy: Copy; switchHref?: string; current?: 'artwork' }) {
  const other = locale === 'ar' ? 'en' : 'ar';
  return (
    <header className="site-header">
      <div className="site-header__inner">
        <BrandLogo locale={locale} label={copy.logoLabel ?? 'FANNAN'} />
        <nav className="site-nav" aria-label={copy.mainNav}>
          <Link href={`/${locale}`}>{copy.home}</Link>
          <Link href={`/${locale}/artworks`} aria-current={current === 'artwork' ? 'page' : undefined}>{copy.artwork}</Link>
          <a href={`/${locale}#categories`}>{copy.categories}</a>
          <a href={`/${locale}#artists`}>{copy.artists}</a>
        </nav>
        <div className="site-actions">
          <Link href={switchHref ?? `/${other}`} className="language-switch" lang={other} hrefLang={other}>{copy.language}</Link>
        </div>
      </div>
    </header>
  );
}
