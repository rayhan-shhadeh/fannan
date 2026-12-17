export const locales = ['ar', 'en'] as const;
export type Locale = typeof locales[number];

export const translations: Record<Locale, { skipToContent: string; foundationTitle: string; foundationDescription: string }> = {
  en: { skipToContent: 'Skip to main content', foundationTitle: 'Web foundation ready', foundationDescription: 'The FANNAN application foundation is running.' },
  ar: { skipToContent: 'انتقل إلى المحتوى الرئيسي', foundationTitle: 'أساس الويب جاهز', foundationDescription: 'أساس تطبيق فنان يعمل الآن.' },
};

export function localeDirection(locale: Locale): 'rtl' | 'ltr' { return locale === 'ar' ? 'rtl' : 'ltr'; }
export function localeLanguage(locale: Locale): string { return locale; }
