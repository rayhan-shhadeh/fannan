import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma, type ArtworkSupply, type CatalogLocale } from '../generated/prisma/client.js';
import { ApiProblem } from '../http/api-error.js';

export const eligibleArtist = {
  verificationStatus: 'approved', publishedAt: { not: null },
  user: { status: 'active', deletedAt: null, capabilities: { some: { capability: 'artist' } } },
} as const satisfies Prisma.ArtistProfileWhereInput;

export const eligibleArtwork = {
  status: 'published', publishedAt: { not: null }, artistProfile: eligibleArtist,
} as const satisfies Prisma.ArtworkWhereInput;

export const artworkInclude = {
  artistProfile: { select: { publicId: true, displayName: true } },
  inventory: true,
  categories: { select: { category: { select: { publicId: true, name: true, translations: true } } },
    orderBy: { category: { publicId: 'asc' } } },
  tags: { select: { tag: { select: { slug: true } } }, orderBy: { tag: { slug: 'asc' } } },
  media: {
    orderBy: { position: 'asc' },
    select: { alt: true, image: { select: { publicId: true, readyKey: true, status: true, purpose: true } } },
  },
  translations: { orderBy: { locale: 'asc' } },
} as const satisfies Prisma.ArtworkInclude;

export type ArtworkRecord = Prisma.ArtworkGetPayload<{ include: typeof artworkInclude }>;

export function localized(row: ArtworkRecord, locale: CatalogLocale) {
  const translation = row.sourceLocale === locale ? undefined : row.translations.find((entry) => entry.locale === locale);
  return {
    title: translation?.title ?? row.title, description: translation?.description ?? row.description,
    locale: translation?.locale ?? row.sourceLocale, fallback: row.sourceLocale !== locale && !translation,
  };
}

export function publicFields(row: ArtworkRecord, locale: CatalogLocale) {
  const inventory = row.inventory;
  const available = inventory?.quantityAvailable ?? 0;
  return {
    id: row.publicId, artistId: row.artistProfile.publicId,
    artist: { id: row.artistProfile.publicId, displayName: row.artistProfile.displayName },
    ...localized(row, locale), medium: row.medium, materials: row.materials, year: row.year, edition: row.edition,
    type: row.type, supplyType: row.supplyType,
    price: row.basePrice ? { amountMinor: row.basePrice.mul(100).toNumber(), currency: row.currency } : null,
    categoryIds: row.categories.map(({ category }) => category.publicId), tags: row.tags.map(({ tag }) => tag.slug),
    dimensions: row.widthMm !== null && row.heightMm !== null ?
      { widthMm: row.widthMm, heightMm: row.heightMm, depthMm: row.depthMm } : null,
    stock: { quantityAvailable: available, available: available > 0 },
    status: row.status, version: row.version, publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

export function ownArtwork(row: ArtworkRecord) {
  return {
    ...publicFields(row, row.sourceLocale), sourceLocale: row.sourceLocale,
    stock: { quantityTotal: row.inventory?.quantityTotal ?? 0, quantityAvailable: row.inventory?.quantityAvailable ?? 0 },
    media: row.media.map(({ alt, image }) => ({ id: image.publicId, alt, status: image.status })),
    translations: row.translations.map(({ locale, title, description }) => ({ locale, title, description })),
    submittedAt: row.submittedAt?.toISOString() ?? null,
  };
}

export function checkStock(supply: ArtworkSupply, total: number, available: number): void {
  if (!Number.isInteger(total) || !Number.isInteger(available) || total < 1 || total > 1_000_000 ||
    available < 0 || available > total || (supply === 'unique' && total !== 1)) {
    throw new ApiProblem(422, 'INVALID_INVENTORY', 'Inventory values do not match the supply type');
  }
}

export function resolveLocale(locale?: CatalogLocale, acceptLanguage?: string): CatalogLocale {
  if (locale) return locale;
  const supported = (acceptLanguage ?? '').slice(0, 512).split(',').map((item) => {
    const [tag, quality] = item.trim().toLowerCase().split(';');
    const language = tag?.split('-')[0];
    return { language, q: quality?.trim().startsWith('q=') ? Number(quality.trim().slice(2)) : 1 };
  }).filter(({ q }) => q > 0 && q <= 1).sort((a, b) => b.q - a.q);
  return supported.find(({ language }) => language === 'ar' || language === 'en')?.language === 'ar' ? 'ar' : 'en';
}

export function searchText(value: string): string {
  return value.normalize('NFKC').toLowerCase()
    // Arabic combining marks are deliberately matched and removed individually.
    // eslint-disable-next-line no-misleading-character-class
    .replace(/[\u0610-\u061a\u0640\u064b-\u065f\u0670]/gu, '')
    .replace(/[أإآٱ]/gu, 'ا').replace(/ى/gu, 'ي').replace(/ؤ/gu, 'و').replace(/ئ/gu, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function fingerprint(value: object): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24);
}

export function encodeCursor(binding: string, key: number | string, id: string) {
  return Buffer.from(JSON.stringify([binding, key, id])).toString('base64url');
}

export function decodeCursor(cursor: string, binding: string, ids: RegExp): { key: number | string; id: string } {
  try {
    if (!/^[A-Za-z0-9_-]{1,300}$/.test(cursor)) throw new BadRequestException();
    const value: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    if (!Array.isArray(value) || value.length !== 3 || value[0] !== binding ||
      typeof value[2] !== 'string' || !ids.test(value[2]) ||
      (typeof value[1] !== 'number' && typeof value[1] !== 'string')) throw new BadRequestException();
    return { key: value[1], id: value[2] };
  } catch {
    throw new ApiProblem(400, 'INVALID_CURSOR', 'Cursor is invalid');
  }
}

export function cursorDate(value: string | number): Date {
  const date = new Date(value);
  if (typeof value !== 'string' || !Number.isFinite(date.getTime()) || date.toISOString() !== value) {
    throw new ApiProblem(400, 'INVALID_CURSOR', 'Cursor is invalid');
  }
  return date;
}
