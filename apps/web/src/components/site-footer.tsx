import Link from 'next/link';
import type { Locale, Copy } from '../lib/i18n';

export function SiteFooter({ locale, copy }: { locale: Locale; copy: Copy }) {
  const year = new Date().getFullYear();
  return <footer className="site-footer"><div className="footer-grid"><div><Link className="wordmark wordmark--footer" href={`/${locale}`}>FANNAN<span aria-hidden="true">·</span></Link><p>{copy.footerDescription}</p></div><div><h2>{copy.footerExplore}</h2><a href={`/${locale}#artwork`}>{copy.artwork}</a><a href={`/${locale}#categories`}>{copy.categories}</a><a href={`/${locale}#artists`}>{copy.artists}</a></div><div><h2>{copy.footerAbout}</h2><p className="footer-muted">{copy.footerDescription}</p></div></div><div className="footer-bottom"><span>{String(copy.copyright).replace('{year}', String(year))}</span><span>ILS · {locale.toUpperCase()}</span></div></footer>;
}
