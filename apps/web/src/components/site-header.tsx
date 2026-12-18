import Link from 'next/link';
import type { Locale, Copy } from '../lib/i18n';

export function SiteHeader({ locale, copy }: { locale: Locale; copy: Copy }) {
  const other = locale === 'ar' ? 'en' : 'ar';
  return <header className="site-header"><div className="site-header__inner">
    <Link className="wordmark" href={`/${locale}`} aria-label="FANNAN">FANNAN<span aria-hidden="true">·</span></Link>
    <nav className="site-nav" aria-label={locale === 'ar' ? 'التنقل الرئيسي' : 'Main navigation'}>
      <a href={`/${locale}#main`}>{copy.home}</a><a href={`/${locale}#artwork`}>{copy.artwork}</a><a href={`/${locale}#categories`}>{copy.categories}</a><a href={`/${locale}#artists`}>{copy.artists}</a>
    </nav>
    <div className="site-actions"><Link href={`/${other}`} className="language-switch" hrefLang={other}>{copy.language}</Link><a href="#account" aria-disabled="true" className="quiet-link">{copy.account}</a><a href="#cart" aria-disabled="true" className="quiet-link">{copy.cart}</a></div>
  </div></header>;
}
