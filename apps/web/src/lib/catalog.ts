import type { components } from '@fannan/api-contracts';
import type { Locale } from './i18n';

export type Money = components['schemas']['Money'];
export type PublicArtist = components['schemas']['ArtistProfileDto'];
export type PublicArtistPage = components['schemas']['PublicArtistPageDto'];
export type Artwork = {
  id: string; title: string; artist?: { id: string; displayName: string }; price: Money | null;
  media?: Array<{ id: string; alt: string; url: string }>;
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
