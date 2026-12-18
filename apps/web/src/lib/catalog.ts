import type { components } from '@fannan/api-contracts';
import type { Locale } from './i18n';

export type Money = components['schemas']['Money'];
export type PublicArtist = components['schemas']['ArtistProfileDto'];
export type PublicArtistPage = components['schemas']['PublicArtistPageDto'];
export type Artwork = {
  id: string; title: string; artist?: { id: string; displayName: string }; price: Money | null;
  media?: Array<{ id: string; alt: string; url: string }>; stock?: { available: boolean };
};
// The categories and products list endpoints do not yet publish response schemas in OpenAPI, so these two are hand-written.
export type Category = { id: string; name: string; slug: string; parentId: string | null; childrenCount: number };

// Server-side only. Both the API and `next dev` default to port 3000; when they differ, set FANNAN_PUBLIC_API_URL.
const apiBase = process.env.FANNAN_PUBLIC_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://127.0.0.1:3000/api/v1';
const REQUEST_TIMEOUT_MS = 5000;

/** Returns `null` for any failure (network, timeout, non-2xx, bad JSON) so callers can tell "unavailable" from "empty". */
async function getJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${apiBase}${path}`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!response.ok) return null;
    return await response.json() as T;
  } catch { return null; }
}

export async function getFeaturedArtwork(locale: Locale): Promise<{ data: Artwork[] } | null> {
  return getJson<{ data: Artwork[] }>(`/products?locale=${locale}&limit=4&sort=newest`);
}

export async function getCategories(locale: Locale): Promise<{ data: Category[] } | null> {
  return getJson<{ data: Category[] }>(`/categories?locale=${locale}&limit=6`);
}

// Artist profiles have a single language, so the directory takes no `locale` (the API rejects unknown parameters).
export async function getPublishedArtists(): Promise<PublicArtistPage | null> {
  return getJson<PublicArtistPage>('/artists?limit=8');
}

// ---- Artwork discovery (Phase 6.3) -------------------------------------------------------------------------------
// Verified against apps/api/src/catalog: GET /products (browse) and GET /search?q= (text search, type=product) share the
// same filters and cursor pagination. Search items are slimmer (thumbnail instead of media, no stock), so both are
// normalised into one card shape below. There is no total count, so the UI offers "next page" only.
export const ARTWORK_SORTS = ['newest', 'price-asc', 'price-desc', 'relevance'] as const;
export type ArtworkSort = typeof ARTWORK_SORTS[number];
export const AVAILABILITY = ['in-stock', 'out-of-stock'] as const;
export type Availability = typeof AVAILABILITY[number];
const CATEGORY_ID = /^cat_[a-z0-9-]{1,60}$/;
export const MIN_SEARCH_LENGTH = 2;
export const PAGE_SIZE = 12;

export type ArtworkQuery = {
  q?: string; category?: string; medium?: string; availability?: Availability; sort?: ArtworkSort;
  /** Whole shekels as typed by the user; converted to integer minor units only when calling the API. */
  minPrice?: string; maxPrice?: string; cursor?: string;
  /** True when the user typed a search that is too short for the backend (2+ characters). */
  searchTooShort?: boolean;
};
export type ArtworkCard = {
  id: string; title: string; artistName?: string; price: Money | null; image?: { url: string; alt: string }; available?: boolean;
};
export type ArtworkResults = { items: ArtworkCard[]; hasMore: boolean; nextCursor: string | null };
export type DiscoveryFilters = { categories: Category[]; mediums: string[] };

type RawParams = Record<string, string | string[] | undefined>;
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)?.trim() || undefined;

/** Turns untrusted URL parameters into a validated query; anything invalid is dropped rather than forwarded. */
export function parseArtworkQuery(params: RawParams): ArtworkQuery {
  const q = first(params.q);
  const query: ArtworkQuery = {};
  if (q) { if (Array.from(q).length >= MIN_SEARCH_LENGTH && q.length <= 120) query.q = q; else query.searchTooShort = true; }
  const category = first(params.category); if (category && CATEGORY_ID.test(category)) query.category = category;
  const medium = first(params.medium); if (medium && medium.length <= 120) query.medium = medium;
  const availability = first(params.availability); if ((AVAILABILITY as readonly string[]).includes(availability ?? '')) query.availability = availability as Availability;
  const sort = first(params.sort);
  // "relevance" only exists for searches; the API rejects it otherwise.
  if ((ARTWORK_SORTS as readonly string[]).includes(sort ?? '') && (sort !== 'relevance' || query.q)) query.sort = sort as ArtworkSort;
  for (const key of ['minPrice', 'maxPrice'] as const) { const value = first(params[key]); if (value && /^\d{1,9}$/.test(value)) query[key] = String(Number(value)); }
  const cursor = first(params.cursor); if (cursor && cursor.length <= 300) query.cursor = cursor;
  return query;
}

/** Query string for links on the discovery page (never includes the cursor unless asked). */
export function artworkQueryString(query: ArtworkQuery, overrides: Partial<ArtworkQuery> = {}): string {
  const merged = { ...query, cursor: undefined, ...overrides };
  const search = new URLSearchParams();
  for (const key of ['q', 'category', 'medium', 'availability', 'sort', 'minPrice', 'maxPrice', 'cursor'] as const) {
    const value = merged[key]; if (value) search.set(key, value);
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

type RawBrowseItem = {
  id: string; title: string; artist?: { displayName: string }; price: Money | null;
  media?: Array<{ url: string; alt: string }>; thumbnail?: { url: string; alt: string } | null; stock?: { available: boolean };
};

export async function getArtworkPage(locale: Locale, query: ArtworkQuery): Promise<ArtworkResults | null> {
  const params = new URLSearchParams({ locale, limit: String(PAGE_SIZE) });
  if (query.q) params.set('q', query.q);
  if (query.category) params.set('category-id', query.category);
  if (query.medium) params.set('medium', query.medium);
  if (query.availability) params.set('availability', query.availability);
  if (query.sort) params.set('sort', query.sort);
  if (query.minPrice) params.set('min-price', String(Number(query.minPrice) * 100)); // whole shekels -> minor units, integers only
  if (query.maxPrice) params.set('max-price', String(Number(query.maxPrice) * 100));
  if (query.cursor) params.set('cursor', query.cursor);
  const page = await getJson<{ data: RawBrowseItem[]; pagination: { hasMore: boolean; nextCursor: string | null } }>(`${query.q ? '/search' : '/products'}?${params}`);
  if (!page) return null;
  const items = page.data.map((raw): ArtworkCard => {
    const image = raw.media?.[0] ?? raw.thumbnail ?? undefined;
    return { id: raw.id, title: raw.title, artistName: raw.artist?.displayName, price: raw.price, image: image?.url ? { url: image.url, alt: image.alt } : undefined, available: raw.stock?.available };
  });
  return { items, hasMore: page.pagination.hasMore, nextCursor: page.pagination.nextCursor };
}

export async function getDiscoveryFilters(locale: Locale): Promise<DiscoveryFilters | null> {
  const filters = await getJson<{ categories: Category[]; media: string[] }>(`/search/filters?locale=${locale}`);
  return filters ? { categories: filters.categories, mediums: filters.media } : null;
}
