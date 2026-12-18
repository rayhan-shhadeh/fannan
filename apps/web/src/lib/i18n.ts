export const locales = ['ar', 'en'] as const;
export type Locale = typeof locales[number];
export type Copy = Record<string, string | readonly string[]>;
export const translations: Record<Locale, Copy> = {
  en: {
    skipToContent: 'Skip to main content', home: 'Home', artwork: 'Artwork', categories: 'Categories', artists: 'Artists', account: 'Account', cart: 'Cart', language: 'العربية',
    heroKicker: 'FANNAN — Palestinian art marketplace', heroTitle: 'Discover art with a story to tell.', heroDescription: 'Original work from Palestinian artists, bringing craft, memory, and contemporary vision together.', exploreArtwork: 'Explore artwork', meetArtists: 'Meet the artists',
    categoriesTitle: 'Find your way in', categoriesDescription: 'Start with the category closest to your taste.', featuredTitle: 'Selected artwork', featuredDescription: 'Published work currently available from FANNAN’s catalog.', artistsTitle: 'Artistic voices', artistsDescription: 'Meet the artists shaping the scene.', footerDescription: 'A Palestinian marketplace for contemporary art and craft.', footerExplore: 'Explore', footerAbout: 'About FANNAN', copyright: '© {year} FANNAN. All rights reserved.', loading: 'Loading…', unavailable: 'This content is unavailable right now.', emptyArtwork: 'No published artwork yet.', priceUnavailable: 'Price on request', artistUnavailable: 'Published artists will appear here soon.', categoryFallback: ['Paintings', 'Sculpture', 'Digital art'],
  },
  ar: {
    skipToContent: 'انتقل إلى المحتوى الرئيسي', home: 'الرئيسية', artwork: 'الأعمال الفنية', categories: 'التصنيفات', artists: 'الفنانون', account: 'الحساب', cart: 'السلة', language: 'English', heroKicker: 'فنّان — سوق الفن الفلسطيني', heroTitle: 'اكتشف الفن الذي يحمل حكاية.', heroDescription: 'أعمال أصلية من فنانين فلسطينيين، تجمع بين الحرفة والذاكرة والرؤية المعاصرة.', exploreArtwork: 'استكشف الأعمال', meetArtists: 'تعرّف إلى الفنانين',
    categoriesTitle: 'مسارات للاكتشاف', categoriesDescription: 'ابدأ من التصنيف الأقرب إلى ذائقتك.', featuredTitle: 'أعمال مختارة', featuredDescription: 'أعمال منشورة ومتاحة من كتالوج فنّان.', artistsTitle: 'أصوات فنية', artistsDescription: 'تعرّف إلى الفنانين الذين يصنعون المشهد.', footerDescription: 'سوق فلسطيني للفن والحرف المعاصرة.', footerExplore: 'اكتشف', footerAbout: 'عن فنّان', copyright: '© {year} فنّان. جميع الحقوق محفوظة.', loading: 'جارٍ التحميل…', unavailable: 'المحتوى غير متاح حالياً.', emptyArtwork: 'لا توجد أعمال منشورة بعد.', priceUnavailable: 'السعر عند الطلب', artistUnavailable: 'سيظهر الفنانون المنشورون هنا قريباً.', categoryFallback: ['لوحات', 'منحوتات', 'فن رقمي'],
  },
};
export function localeDirection(locale: Locale): 'rtl' | 'ltr' { return locale === 'ar' ? 'rtl' : 'ltr'; }
export function localeLanguage(locale: Locale): string { return locale; }
