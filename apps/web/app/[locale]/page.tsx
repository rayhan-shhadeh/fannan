import { translations, type Locale } from '../../src/lib/i18n';

export default async function FoundationPage({ params }: Readonly<{ params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  const copy = translations[locale as Locale];
  return <main id="main" className="foundation-shell"><div className="foundation-card"><p className="eyebrow">FANNAN</p><h1>{copy.foundationTitle}</h1><p>{copy.foundationDescription}</p></div></main>;
}
