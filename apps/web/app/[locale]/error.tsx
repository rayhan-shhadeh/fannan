'use client';

import { useParams } from 'next/navigation';
import { resolveLocale, translations } from '../../src/lib/i18n';

export default function LocaleError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const params = useParams<{ locale?: string }>();
  const copy = translations[resolveLocale(params.locale ?? 'en')];
  return (
    <main id="main" tabIndex={-1} className="error-page">
      <h1>{copy.errorTitle}</h1>
      <p>{copy.errorBody}</p>
      <button type="button" className="button button--primary" onClick={reset}>{copy.errorRetry}</button>
    </main>
  );
}
