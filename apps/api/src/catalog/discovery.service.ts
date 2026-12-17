import { Injectable, NotFoundException } from '@nestjs/common';
import { EvidenceObjectStore } from '../artist/evidence-infrastructure.js';
import { PROFILE_ID, type Actor } from '../artist/onboarding.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma, type CatalogLocale } from '../generated/prisma/client.js';
import { ApiProblem } from '../http/api-error.js';
import { CATEGORY_ID, PRODUCT_ID, type CatalogQueryDto, type CatalogSort, type CategoryQueryDto } from './catalog.dto.js';
import {
  artworkInclude, cursorDate, decodeCursor, eligibleArtwork, encodeCursor, fingerprint, publicFields, searchText,
  type ArtworkRecord,
} from './catalog.shared.js';

type IndexedRow = { id: string; publishedAt: Date; amount: Prisma.Decimal; score: number };
const order: Record<CatalogSort, Prisma.Sql> = {
  newest: Prisma.sql`"publishedAt" DESC, id DESC`,
  'price-asc': Prisma.sql`amount ASC, id ASC`,
  'price-desc': Prisma.sql`amount DESC, id DESC`,
  relevance: Prisma.sql`score DESC, id DESC`,
};
const categoryInclude = (locale: CatalogLocale) => ({
  parent: { select: { publicId: true } }, translations: { where: { locale }, select: { name: true } },
  _count: { select: { children: { where: { active: true } } } },
}) as const;

type CategoryRow = Prisma.CategoryGetPayload<{ include: ReturnType<typeof categoryInclude> }>;
function categoryFields(row: CategoryRow) {
  return {
    id: row.publicId, name: row.translations[0]?.name ?? row.name, slug: row.slug,
    parentId: row.parent?.publicId ?? null, childrenCount: row._count.children,
  };
}

function invalidCursor(): never {
  throw new ApiProblem(400, 'INVALID_CURSOR', 'Cursor is invalid');
}

function invalidFilter(message: string): never {
  throw new ApiProblem(422, 'VALIDATION_ERROR', message);
}

function finiteKey(value: number | string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) invalidCursor();
  return value;
}

@Injectable()
export class DiscoveryService {
  constructor(private readonly db: PrismaService, private readonly store: EvidenceObjectStore) {}

  async preview(row: ArtworkRecord, maxImages = 8) {
    const images = row.media
      .filter(({ image }) => image.purpose === 'artwork' && image.status === 'ready' && image.readyKey?.startsWith('artwork-preview/ready/'))
      .slice(0, maxImages);
    return Promise.all(images.map(async ({ image, alt }) => ({
      id: image.publicId, alt, mimeType: 'image/webp', url: await this.store.reviewUrl(image.readyKey!),
    })));
  }

  async publicDetail(id: string, locale: CatalogLocale) {
    const row = await this.db.artwork.findFirst({
      where: { ...eligibleArtwork, publicId: id }, include: artworkInclude,
    });
    if (!row) throw new NotFoundException();
    return { ...publicFields(row, locale), media: await this.preview(row) };
  }

  private async media(id: string, actor?: Actor) {
    const row = await this.db.artistEvidence.findFirst({
      where: {
        publicId: id, purpose: 'artwork', status: 'ready', readyKey: { startsWith: 'artwork-preview/ready/' },
        owner: actor ? {
          publicId: actor.publicId, status: 'active', deletedAt: null,
          capabilities: { some: { capability: 'artist' } }, artistProfile: { verificationStatus: 'approved' },
        } : undefined,
        artworks: actor ? undefined : { some: { artwork: eligibleArtwork } },
      },
      select: { publicId: true, readyKey: true, sizeBytes: true },
    });
    if (!row?.readyKey) throw new NotFoundException();
    return { id: row.publicId, kind: 'image', mimeType: 'image/webp', sourceSize: row.sizeBytes, status: 'ready',
      url: await this.store.reviewUrl(row.readyKey) };
  }

  publicMedia(id: string) { return this.media(id); }

  ownedMedia(actor: Actor, id: string) { return this.media(id, actor); }

  private conditions(query: CatalogQueryDto): Prisma.Sql[] {
    const min = query['min-price'];
    const max = query['max-price'];
    if (min !== undefined && max !== undefined && min > max) invalidFilter('Price bounds are invalid');
    const filters: Prisma.Sql[] = [];
    if (min !== undefined) filters.push(Prisma.sql`a.base_price >= ${new Prisma.Decimal(min).div(100)}`);
    if (max !== undefined) filters.push(Prisma.sql`a.base_price <= ${new Prisma.Decimal(max).div(100)}`);
    if (query.kind) filters.push(Prisma.sql`a.type::text = ${query.kind}`);
    if (query.medium) filters.push(Prisma.sql`lower(a.medium) = lower(${query.medium})`);
    if (query.location) filters.push(Prisma.sql`lower(p.location) = lower(${query.location})`);
    if (query['artist-id']) filters.push(Prisma.sql`p.public_id = ${query['artist-id']}`);
    if (query.availability) filters.push(query.availability === 'in-stock' ? Prisma.sql`i.quantity_available > 0` : Prisma.sql`i.quantity_available = 0`);
    if (query.tag) filters.push(Prisma.sql`EXISTS (
      SELECT 1 FROM artwork_tags at JOIN tags t ON t.id = at.tag_id
      WHERE at.artwork_id = a.id AND t.slug = ${query.tag}
    )`);
    if (query['category-id']) filters.push(Prisma.sql`EXISTS (
      WITH RECURSIVE eligible_categories(id) AS (
        SELECT id FROM categories WHERE public_id = ${query['category-id']} AND active
        UNION
        SELECT c.id FROM categories c JOIN eligible_categories parent ON c.parent_id = parent.id WHERE c.active
      )
      SELECT 1 FROM artwork_categories ac JOIN eligible_categories c ON c.id = ac.category_id WHERE ac.artwork_id = a.id
    )`);
    return filters;
  }

  async browse(query: CatalogQueryDto, locale: CatalogLocale, term?: string) {
    const normalized = term === undefined ? undefined : searchText(term);
    if (term !== undefined && (!normalized || normalized.length < 2)) invalidFilter('Search must contain at least two searchable characters');
    const sort = query.sort ?? (normalized ? 'relevance' : 'newest');
    if (sort === 'relevance' && !normalized) invalidFilter('Relevance sorting requires a search query');
    const { cursor, limit, ...identity } = query;
    const binding = fingerprint({ sort, locale, normalized, identity });
    const after = cursor ? decodeCursor(cursor, binding, PRODUCT_ID) : undefined;
    let seek = Prisma.empty;
    if (after) {
      if (sort === 'newest') seek = Prisma.sql`WHERE ("publishedAt", id) < (${cursorDate(after.key)}, ${after.id})`;
      else if (sort === 'relevance') seek = Prisma.sql`WHERE (score, id) < (${finiteKey(after.key)}, ${after.id})`;
      else {
        const amount = new Prisma.Decimal(finiteKey(after.key)).div(100);
        seek = sort === 'price-asc' ? Prisma.sql`WHERE (amount, id) > (${amount}, ${after.id})` :
          Prisma.sql`WHERE (amount, id) < (${amount}, ${after.id})`;
      }
    }
    const filters = this.conditions(query);
    const filterSql = filters.length ? Prisma.sql`AND ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
    const vector = Prisma.sql`to_tsvector('simple', d.text)`;
    const tsQuery = Prisma.sql`plainto_tsquery('simple', ${normalized ?? ''})`;
    const score = normalized ? Prisma.sql`(
      CASE WHEN d.title = ${normalized} THEN 2000 ELSE 0 END
      + (ts_rank_cd(${vector}, ${tsQuery}) * 1000)::integer
      + (word_similarity(${normalized}, d.text) * 500)::integer
      + CASE WHEN position(${normalized} IN fannan_catalog_text(p.display_name)) > 0 THEN 700 ELSE 0 END
    )` : Prisma.sql`0`;
    const join = normalized ? Prisma.sql`JOIN artwork_search_documents d ON d.artwork_id = a.id AND d.locale::text = ${locale}` : Prisma.empty;
    const match = normalized ? Prisma.sql`AND (
      ${vector} @@ ${tsQuery} OR d.text %> ${normalized}
      OR position(${normalized} IN fannan_catalog_text(p.display_name)) > 0
    )` : Prisma.empty;
    const rows = await this.db.$queryRaw<IndexedRow[]>`
      WITH matches AS (
        SELECT a.public_id AS id, a.published_at AS "publishedAt", a.base_price AS amount, ${score} AS score
        FROM artworks a
        JOIN inventory i ON i.artwork_id = a.id
        JOIN artist_profiles p ON p.id = a.artist_profile_id
        JOIN users u ON u.id = p.user_id
        JOIN user_capabilities uc ON uc.user_id = u.id AND uc.capability = 'artist'
        ${join}
        WHERE a.status = 'published' AND a.published_at IS NOT NULL AND a.base_price IS NOT NULL
          AND p.verification_status = 'approved' AND p.published_at IS NOT NULL
          AND u.status = 'active' AND u.deleted_at IS NULL
          ${filterSql}
          ${match}
      )
      SELECT * FROM matches ${seek} ORDER BY ${order[sort]} LIMIT ${limit + 1}
    `;
    const page = rows.slice(0, limit);
    const records = await this.db.artwork.findMany({
      where: { ...eligibleArtwork, publicId: { in: page.map(({ id }) => id) } }, include: artworkInclude,
    });
    const byId = new Map(records.map((row) => [row.publicId, row]));
    const data = await Promise.all(page.flatMap((rank) => {
      const row = byId.get(rank.id);
      if (!row) return [];
      return [this.preview(row, 1).then((media) => normalized ? {
        type: 'product', id: row.publicId, title: publicFields(row, locale).title, thumbnail: media[0] ?? null,
        artist: { id: row.artistProfile.publicId, displayName: row.artistProfile.displayName },
        price: publicFields(row, locale).price, score: rank.score, highlights: [],
      } : { ...publicFields(row, locale), media })];
    }));
    const last = page.at(-1);
    const hasMore = rows.length > limit;
    return { data, pagination: { hasMore, nextCursor: hasMore && last ? encodeCursor(binding,
      sort === 'newest' ? last.publishedAt.toISOString() : sort === 'relevance' ? last.score : last.amount.mul(100).toNumber(),
      last.id) : null } };
  }

  async searchArtists(query: CatalogQueryDto, term: string) {
    const termText = searchText(term);
    if (termText.length < 2) invalidFilter('Search must contain at least two searchable characters');
    if (query.kind || query.medium || query.tag || query.availability || query['category-id'] ||
      query['min-price'] !== undefined || query['max-price'] !== undefined ||
      query.sort === 'price-asc' || query.sort === 'price-desc') {
      invalidFilter('Artwork filters and price sorting are unavailable for artist search');
    }
    const sort = query.sort ?? 'relevance';
    const binding = fingerprint({ termText, type: 'artist', sort, location: query.location, id: query['artist-id'] });
    const cursor = query.cursor ? decodeCursor(query.cursor, binding, PROFILE_ID) : undefined;
    const keyset = !cursor ? Prisma.empty : sort === 'newest'
      ? Prisma.sql`WHERE ("publishedAt", id) < (${cursorDate(cursor.key)}, ${cursor.id})`
      : Prisma.sql`WHERE (score, id) < (${finiteKey(cursor.key)}, ${cursor.id})`;
    const name = Prisma.sql`fannan_catalog_text(p.display_name)`;
    const biography = Prisma.sql`fannan_catalog_text(coalesce(p.public_bio, ''))`;
    const artistLocation = query.location ? Prisma.sql`AND lower(p.location) = lower(${query.location})` : Prisma.empty;
    const artistId = query['artist-id'] ? Prisma.sql`AND p.public_id = ${query['artist-id']}` : Prisma.empty;
    const rows = await this.db.$queryRaw<{ id: string; title: string; publishedAt: Date; score: number }[]>`
      WITH matches AS (
        SELECT p.public_id AS id, p.display_name AS title, p.published_at AS "publishedAt",
          (CASE WHEN ${name} = ${termText} THEN 2000 ELSE 0 END
           + (word_similarity(${termText}, ${name}) * 1000)::integer) AS score
        FROM artist_profiles p JOIN users u ON u.id = p.user_id
        JOIN user_capabilities uc ON uc.user_id = u.id AND uc.capability = 'artist'
        WHERE p.verification_status = 'approved' AND p.published_at IS NOT NULL
          AND u.status = 'active' AND u.deleted_at IS NULL
          ${artistLocation} ${artistId}
          AND (${name} %> ${termText}
            OR to_tsvector('simple', ${name} || ' ' || ${biography}) @@ plainto_tsquery('simple', ${termText}))
      )
      SELECT * FROM matches ${keyset} ORDER BY ${order[sort]} LIMIT ${query.limit + 1}
    `;
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map(({ id, title, score }) => ({
        type: 'artist', id, title, thumbnail: null, artist: { id, displayName: title }, price: null, score, highlights: [],
      })),
      pagination: { hasMore, nextCursor: hasMore && last ?
        encodeCursor(binding, sort === 'newest' ? last.publishedAt.toISOString() : last.score, last.id) : null },
    };
  }

  async categories(query: CategoryQueryDto, locale: CatalogLocale) {
    const parentPublic = query['parent-id'];
    const binding = fingerprint({ parentPublic, locale });
    const cursor = query.cursor ? decodeCursor(query.cursor, binding, CATEGORY_ID) : undefined;
    const sort = cursor ? finiteKey(cursor.key) : undefined;
    const rows = await this.db.category.findMany({
      where: {
        active: true, parentId: parentPublic ? undefined : null,
        parent: parentPublic ? { publicId: parentPublic, active: true } : undefined,
        OR: cursor ? [{ displayOrder: { gt: sort } }, { displayOrder: sort, publicId: { gt: cursor.id } }] : undefined,
      },
      include: categoryInclude(locale), orderBy: [{ displayOrder: 'asc' }, { publicId: 'asc' }], take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const hasMore = rows.length > query.limit;
    return { data: page.map(categoryFields), pagination: {
      hasMore, nextCursor: hasMore && last ? encodeCursor(binding, last.displayOrder, last.publicId) : null,
    } };
  }

  async category(id: string, locale: CatalogLocale) {
    const row = await this.db.category.findFirst({
      where: { publicId: id, active: true, OR: [{ parentId: null }, { parent: { active: true } }] },
      include: categoryInclude(locale),
    });
    if (!row) throw new NotFoundException();
    return categoryFields(row);
  }

  async filters(locale: CatalogLocale) {
    const [categories, media] = await Promise.all([
      this.categories({ limit: 100 }, locale),
      this.db.artwork.findMany({
        where: { ...eligibleArtwork, medium: { not: null } }, select: { medium: true },
        distinct: ['medium'], orderBy: { medium: 'asc' }, take: 100,
      }),
    ]);
    return { categories: categories.data, media: media.map(({ medium }) => medium), currency: 'USD',
      kinds: ['physical', 'digital'], availability: ['in-stock', 'out-of-stock'] };
  }
}
