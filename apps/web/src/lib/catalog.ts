import type { components } from '@fannan/api-contracts';
import type { Locale } from './i18n';

export type Money = components['schemas']['Money'];
export type Artwork = {
  id: string; title: string; artist?: { id: string; displayName: string }; price: Money | null;
  media?: Array<{ id: string; alt: string; url: string }>;
};
export type Category = { id: string; name: string; slug: string; childrenCount: number };

const apiBase = process.env.FANNAN_PUBLIC_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://127.0.0.1:3000/api/v1';

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${apiBase}${path}`, { next: { revalidate: 60 } });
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
