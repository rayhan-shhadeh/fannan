import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { locales, localeDirection, localeLanguage, translations, type Locale } from '../../src/lib/i18n';
import '../../src/styles/globals.css';

export const metadata: Metadata = {
  title: { default: 'FANNAN', template: '%s | FANNAN' },
  description: 'FANNAN web foundation',
};

export function generateStaticParams() { return locales.map((locale) => ({ locale })); }

export default async function LocaleLayout({ children, params }: Readonly<{ children: React.ReactNode; params: Promise<{ locale: string }> }>) {
  const { locale: rawLocale } = await params;
  if (!locales.includes(rawLocale as Locale)) notFound();
  const locale = rawLocale as Locale;
  return <html lang={localeLanguage(locale)} dir={localeDirection(locale)}><body><a className="skip-link" href="#main">{translations[locale].skipToContent}</a>{children}</body></html>;
}
