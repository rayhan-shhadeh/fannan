import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { locales, localeDirection, localeLanguage, resolveLocale, translations, type Locale } from '../../src/lib/i18n';
import '../../src/styles/globals.css';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = resolveLocale(rawLocale);
  return { title: { default: locale === 'ar' ? 'فنّان — سوق الفن الفلسطيني' : 'FANNAN — Palestinian art marketplace', template: '%s | FANNAN' }, description: translations[locale].heroDescription };
}

export function generateStaticParams() { return locales.map((locale) => ({ locale })); }

export default async function LocaleLayout({ children, params }: Readonly<{ children: React.ReactNode; params: Promise<{ locale: string }> }>) {
  const { locale: rawLocale } = await params;
  if (!(locales as readonly string[]).includes(rawLocale)) notFound();
  const locale = rawLocale as Locale;
  return <html lang={localeLanguage(locale)} dir={localeDirection(locale)}><body><a className="skip-link" href="#main">{translations[locale].skipToContent}</a>{children}</body></html>;
}
