export const locales = ['ar', 'en'] as const;
export type Locale = typeof locales[number];
export type Copy = Record<string, string>;

// Voice follows the brand guide: a knowledgeable curator, warm and human; "Collection" not "Category"; errors never blame the user.
export const translations: Record<Locale, Copy> = {
  en: {
    skipToContent: 'Skip to main content', home: 'Home', artwork: 'Artwork', categories: 'Collections', artists: 'Artists', language: 'العربية',
    logoLabel: 'FANNAN — Home', mainNav: 'Main navigation', footerNav: 'Footer navigation',
    heroKicker: 'FANNAN — Palestinian art marketplace', heroTitle: 'Discover art with a story to tell.', heroDescription: 'Original work from Palestinian artists, bringing craft, memory, and contemporary vision together.', exploreArtwork: 'Explore artwork', meetArtists: 'Meet the artists',
    categoriesTitle: 'Find your way in', categoriesDescription: 'Start with the collection closest to your taste.', emptyCategories: 'Our collections are being curated. Please check back soon.',
    featuredTitle: 'Selected artwork', featuredDescription: 'Published work currently available from FANNAN’s catalog.', emptyArtwork: 'Our gallery is waiting for its first masterpiece.', priceUnavailable: 'Price on request',
    artistsTitle: 'Artistic voices', artistsDescription: 'Meet the artists shaping the scene.', emptyArtists: 'Our artists are preparing their galleries. Please check back soon.',
    unavailable: 'We couldn’t load this right now. Please try again in a moment.',
    footerDescription: 'A Palestinian marketplace for contemporary art and craft.', footerExplore: 'Explore', copyright: '© {year} FANNAN. All rights reserved.', currencyNote: 'Prices are shown in ILS (₪)',
    errorTitle: 'Something went wrong on our side', errorBody: 'Please try again. If it keeps happening, come back in a little while.', errorRetry: 'Try again',
  },
  ar: {
    skipToContent: 'انتقل إلى المحتوى الرئيسي', home: 'الرئيسية', artwork: 'الأعمال الفنية', categories: 'المجموعات', artists: 'الفنانون', language: 'English',
    logoLabel: 'فنّان — الرئيسية', mainNav: 'التنقل الرئيسي', footerNav: 'روابط التذييل',
    heroKicker: 'فنّان — سوق الفن الفلسطيني', heroTitle: 'اكتشف الفن الذي يحمل حكاية.', heroDescription: 'أعمال أصلية من فنانين فلسطينيين، تجمع بين الحرفة والذاكرة والرؤية المعاصرة.', exploreArtwork: 'استكشف الأعمال', meetArtists: 'تعرّف إلى الفنانين',
    categoriesTitle: 'مسارات للاكتشاف', categoriesDescription: 'ابدأ من المجموعة الأقرب إلى ذائقتك.', emptyCategories: 'نعمل على تنسيق مجموعاتنا. تفقّد الصفحة قريباً.',
    featuredTitle: 'أعمال مختارة', featuredDescription: 'أعمال منشورة ومتاحة من كتالوج فنّان.', emptyArtwork: 'معرضنا ينتظر أول تحفة فنية.', priceUnavailable: 'السعر عند الطلب',
    artistsTitle: 'أصوات فنية', artistsDescription: 'تعرّف إلى الفنانين الذين يصنعون المشهد.', emptyArtists: 'فنانونا يجهّزون معارضهم. تفقّد الصفحة قريباً.',
    unavailable: 'تعذّر تحميل هذا المحتوى الآن. يُرجى المحاولة بعد قليل.',
    footerDescription: 'سوق فلسطيني للفن والحرف المعاصرة.', footerExplore: 'اكتشف', copyright: '© {year} فنّان. جميع الحقوق محفوظة.', currencyNote: 'الأسعار معروضة بالشيكل (₪)',
    errorTitle: 'حدث خطأ من جانبنا', errorBody: 'يُرجى المحاولة مرة أخرى. وإن تكرر الأمر فعاود الزيارة بعد قليل.', errorRetry: 'حاول مرة أخرى',
  },
};
export function localeDirection(locale: Locale): 'rtl' | 'ltr' { return locale === 'ar' ? 'rtl' : 'ltr'; }
export function localeLanguage(locale: Locale): string { return locale; }
export function resolveLocale(raw: string): Locale { return (locales as readonly string[]).includes(raw) ? raw as Locale : 'en'; }
