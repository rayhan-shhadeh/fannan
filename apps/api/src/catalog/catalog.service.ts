import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { artistCommand, publicId, versionConflict, type Actor } from '../artist/onboarding.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma, type Artwork, type ArtworkStatus } from '../generated/prisma/client.js';
import { ApiProblem } from '../http/api-error.js';
import { catalogModerate, PRODUCT_ID, type ArtworkDecisionDto, type CreateArtworkDto, type EditArtworkDto, type PageDto, type StockDto } from './catalog.dto.js';
import { artworkInclude, checkStock, cursorDate, decodeCursor, encodeCursor, localized, ownArtwork, searchText, type ArtworkRecord } from './catalog.shared.js';

const active = { status: 'active', deletedAt: null } as const;

function conflict(): never {
  throw new ApiProblem(409, 'ARTWORK_STATE_CONFLICT', 'Artwork is not in a state that allows this action');
}

function badFields(message: string): never {
  throw new ApiProblem(422, 'VALIDATION_ERROR', message);
}

function inputFingerprint(body: object): Prisma.InputJsonObject {
  // DTOs are built from a fixed shape. Sorting makes nested key order irrelevant for retries.
  const normalized = JSON.stringify(body, (_, value: unknown) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
    const record = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
  return { body: normalized };
}

function metadata(input: EditArtworkDto) {
  return {
    title: input.title, description: input.description, medium: input.medium, edition: input.edition,
    year: input.year, materials: input.materials, widthMm: input.dimensions?.widthMm,
    heightMm: input.dimensions?.heightMm,
    depthMm: input.dimensions === undefined ? undefined : input.dimensions.depthMm ?? null,
    basePrice: input.price ? new Prisma.Decimal(input.price.amountMinor).div(100) : undefined,
    currency: input.price?.currency,
  };
}

@Injectable()
export class CatalogService {
  constructor(private readonly db: PrismaService) {}

  private async seller(tx: Prisma.TransactionClient, actor: Actor) {
    const profile = await tx.artistProfile.findFirst({
      where: {
        verificationStatus: 'approved',
        user: { ...active, publicId: actor.publicId, capabilities: { some: { capability: 'artist' } } },
      },
      select: { id: true, userId: true, publishedAt: true },
    });
    if (!profile) throw new ForbiddenException();
    return profile;
  }

  private async owned(tx: Prisma.TransactionClient, id: string, profileId: string) {
    const row = await tx.artwork.findFirst({ where: { publicId: id, artistProfileId: profileId }, include: artworkInclude });
    if (!row) throw new NotFoundException();
    return row;
  }

  private async updateVersion(
    tx: Prisma.TransactionClient, row: Artwork, version: number, data: Prisma.ArtworkUpdateManyMutationInput,
  ): Promise<void> {
    if (row.version !== version) versionConflict();
    const updated = await tx.artwork.updateMany({
      where: { id: row.id, version, status: row.status },
      data: { ...data, version: { increment: 1 } },
    });
    if (!updated.count) versionConflict();
  }

  private async syncMetadata(tx: Prisma.TransactionClient, row: Artwork, ownerId: string, input: EditArtworkDto) {
    if (input.categoryIds !== undefined) {
      const categories = await tx.category.findMany({
        where: { publicId: { in: input.categoryIds }, active: true }, select: { id: true },
      });
      if (categories.length !== input.categoryIds.length) badFields('A requested category is unavailable');
      await tx.artworkCategory.deleteMany({ where: { artworkId: row.id } });
      if (categories.length) await tx.artworkCategory.createMany({
        data: categories.map(({ id }) => ({ artworkId: row.id, categoryId: id })),
      });
    }
    if (input.tags !== undefined) {
      const tags = await tx.tag.findMany({ where: { slug: { in: input.tags } }, select: { id: true } });
      if (tags.length !== input.tags.length) badFields('A requested tag is unavailable');
      await tx.artworkTag.deleteMany({ where: { artworkId: row.id } });
      if (tags.length) await tx.artworkTag.createMany({ data: tags.map(({ id }) => ({ artworkId: row.id, tagId: id })) });
    }
    if (input.media !== undefined) {
      const ids = input.media.map(({ id }) => id);
      if (new Set(ids).size !== ids.length) badFields('Artwork image IDs must be distinct');
      const images = await tx.artistEvidence.findMany({
        where: { publicId: { in: ids }, ownerId, purpose: 'artwork', status: 'ready', readyKey: { not: null } },
        select: { id: true, publicId: true },
      });
      const byPublicId = new Map(images.map(({ id, publicId: key }) => [key, id]));
      const links = input.media.map(({ id, alt }, position) => {
        const imageId = byPublicId.get(id);
        if (!imageId) badFields('A requested artwork image is unavailable');
        return { artworkId: row.id, imageId, alt, position };
      });
      await tx.artworkMedia.deleteMany({ where: { artworkId: row.id } });
      if (links.length) await tx.artworkMedia.createMany({ data: links });
    }
    if (input.translations !== undefined) {
      if (input.translations.some(({ locale }) => locale === row.sourceLocale)) badFields('Translations must use the other supported locale');
      await tx.artworkTranslation.deleteMany({ where: { artworkId: row.id } });
      if (input.translations.length) await tx.artworkTranslation.createMany({
        data: input.translations.map(({ locale, title, description }) => ({ artworkId: row.id, locale, title, description })),
      });
    }
  }

  create(actor: Actor, key: string, body: CreateArtworkDto) {
    const { title, supplyType, type, sourceLocale, stock } = body;
    if (!title) badFields('Artwork title is required');
    const total = stock.quantityTotal ?? 1;
    checkStock(supplyType, total, stock.quantityAvailable);
    return this.db.$transaction(async (tx) => {
      const seller = await this.seller(tx, actor);
      return artistCommand(tx, seller.userId, 'artwork-create', key, inputFingerprint(body), async () => {
        const artwork = await tx.artwork.create({
          data: { ...metadata(body), title, type, supplyType, sourceLocale, artistProfileId: seller.id,
            publicId: publicId('prd'), inventory: { create: { quantityTotal: total, quantityAvailable: stock.quantityAvailable } } },
        });
        await this.syncMetadata(tx, artwork, seller.userId, body);
        return ownArtwork(await this.owned(tx, artwork.publicId, seller.id));
      });
    });
  }

  async listOwn(actor: Actor, page: PageDto) {
    const seller = await this.seller(this.db, actor);
    const cursor = page.cursor ? decodeCursor(page.cursor, 'owner:' + seller.id.slice(0, 12), PRODUCT_ID) : undefined;
    const at = cursor ? cursorDate(cursor.key) : undefined;
    const rows = await this.db.artwork.findMany({
      where: { artistProfileId: seller.id, OR: cursor ? [
        { createdAt: { lt: at } }, { createdAt: at, publicId: { lt: cursor.id } },
      ] : undefined },
      include: artworkInclude, orderBy: [{ createdAt: 'desc' }, { publicId: 'desc' }], take: page.limit + 1,
    });
    const result = rows.slice(0, page.limit);
    const last = result.at(-1);
    const hasMore = rows.length > page.limit;
    return { data: result.map(ownArtwork), pagination: {
      hasMore, nextCursor: hasMore && last ? encodeCursor('owner:' + seller.id.slice(0, 12), last.createdAt.toISOString(), last.publicId) : null,
    } };
  }

  async getOwn(actor: Actor, id: string) {
    const seller = await this.seller(this.db, actor);
    const row = await this.owned(this.db, id, seller.id);
    const moderation = await this.db.artworkModeration.findFirst({
      where: { artworkId: row.id }, orderBy: { reviewedVersion: 'desc' },
      select: { action: true, reason: true, decidedAt: true },
    });
    return { ...ownArtwork(row), moderation: moderation ?
      { action: moderation.action, reason: moderation.action === 'approve' ? null : moderation.reason,
        decidedAt: moderation.decidedAt.toISOString() } : null };
  }

  async edit(actor: Actor, id: string, version: number, body: EditArtworkDto) {
    if (!Object.values(body).some((value) => value !== undefined)) badFields('Supply at least one editable artwork field');
    return this.db.$transaction(async (tx) => {
      const seller = await this.seller(tx, actor);
      const artwork = await this.owned(tx, id, seller.id);
      if (artwork.status !== 'draft' && artwork.status !== 'published' && artwork.status !== 'hidden') conflict();
      await this.updateVersion(tx, artwork, version, { ...metadata(body), status: 'draft', publishedAt: null, submittedAt: null });
      await this.syncMetadata(tx, artwork, seller.userId, body);
      if (artwork.status === 'published') await tx.artworkSearchDocument.deleteMany({ where: { artworkId: artwork.id } });
      return ownArtwork(await this.owned(tx, id, seller.id));
    });
  }

  stock(actor: Actor, id: string, version: number, key: string, body: StockDto) {
    return this.db.$transaction(async (tx) => {
      const seller = await this.seller(tx, actor);
      return artistCommand(tx, seller.userId, 'artwork-stock:' + id, key, { version, ...inputFingerprint(body) }, async () => {
        const row = await this.owned(tx, id, seller.id);
        if (['archived', 'suspended', 'pending_review'].includes(row.status) || !row.inventory) conflict();
        const total = body.quantityTotal ?? row.inventory.quantityTotal;
        checkStock(row.supplyType, total, body.quantityAvailable);
        await this.updateVersion(tx, row, version, {});
        await tx.inventory.update({
          where: { artworkId: row.id }, data: { quantityTotal: total, quantityAvailable: body.quantityAvailable },
        });
        return ownArtwork(await this.owned(tx, id, seller.id));
      });
    });
  }

  private async completeListing(tx: Prisma.TransactionClient, artwork: ArtworkRecord) {
    if (!artwork.description || !artwork.medium || !artwork.basePrice || !artwork.inventory ||
      !artwork.categories.length || !artwork.media.length ||
      artwork.media.some(({ image }) => image.purpose !== 'artwork' || image.status !== 'ready' || !image.readyKey) ||
      (artwork.type === 'physical' && (!artwork.widthMm || !artwork.heightMm))) {
      throw new ApiProblem(422, 'ARTWORK_INCOMPLETE', 'Artwork is missing publication requirements');
    }
    const count = await tx.artworkCategory.count({ where: { artworkId: artwork.id, category: { active: true } } });
    if (count !== artwork.categories.length) badFields('An artwork category is unavailable');
  }

  transition(actor: Actor, id: string, version: number, key: string, action: 'publish' | 'hide' | 'archive') {
    return this.db.$transaction(async (tx) => {
      const seller = await this.seller(tx, actor);
      return artistCommand(tx, seller.userId, 'artwork-' + action + ':' + id, key, { version }, async () => {
        const row = await this.owned(tx, id, seller.id);
        const allowed = {
          publish: ['draft', 'hidden'], hide: ['published'], archive: ['draft', 'hidden', 'published', 'pending_review'],
        } satisfies Record<typeof action, ArtworkStatus[]>;
        if (!allowed[action].some((status) => status === row.status)) conflict();
        if (action === 'publish') {
          if (!seller.publishedAt) throw new ApiProblem(409, 'ARTIST_PROFILE_NOT_PUBLIC', 'Publish the artist profile before submitting artwork');
          await this.completeListing(tx, row);
        }
        await this.updateVersion(tx, row, version, {
          status: action === 'publish' ? 'pending_review' : action === 'hide' ? 'hidden' : 'archived',
          submittedAt: action === 'publish' ? new Date() : null, publishedAt: null,
        });
        if (row.status === 'published') await tx.artworkSearchDocument.deleteMany({ where: { artworkId: row.id } });
        return ownArtwork(await this.owned(tx, id, seller.id));
      });
    });
  }

  async moderationQueue(page: PageDto) {
    const cursor = page.cursor ? decodeCursor(page.cursor, 'catalog-moderation', PRODUCT_ID) : undefined;
    const at = cursor ? cursorDate(cursor.key) : undefined;
    const rows = await this.db.artwork.findMany({
      where: { status: 'pending_review', submittedAt: { not: null }, OR: cursor ? [
        { submittedAt: { gt: at } }, { submittedAt: at, publicId: { gt: cursor.id } },
      ] : undefined },
      orderBy: [{ submittedAt: 'asc' }, { publicId: 'asc' }], include: artworkInclude, take: page.limit + 1,
    });
    const result = rows.slice(0, page.limit);
    const last = result.at(-1);
    const hasMore = rows.length > page.limit;
    return { data: result.map((row) => ({
      id: row.publicId, artistId: row.artistProfile.publicId, title: row.title, version: row.version,
      submittedAt: row.submittedAt?.toISOString() ?? null,
    })), pagination: { hasMore, nextCursor: hasMore && last?.submittedAt ?
      encodeCursor('catalog-moderation', last.submittedAt.toISOString(), last.publicId) : null } };
  }

  async pendingPreview(id: string) {
    const row = await this.db.artwork.findFirst({ where: { publicId: id, status: 'pending_review' }, include: artworkInclude });
    if (!row) throw new NotFoundException();
    return row;
  }

  moderate(actor: Actor, id: string, version: number, key: string, body: ArtworkDecisionDto) {
    return this.db.$transaction(async (tx) => {
      const reviewer = await tx.user.findFirst({
        where: { ...active, publicId: actor.publicId, capabilities: { some: { capability: 'admin' } },
          permissions: { some: { permission: catalogModerate } } }, select: { id: true },
      });
      if (!reviewer) throw new ForbiddenException();
      return artistCommand(tx, reviewer.id, 'artwork-moderate:' + id, key, { version, action: body.action, reason: body.reason }, async () => {
        const artwork = await tx.artwork.findUnique({ where: { publicId: id }, include: artworkInclude });
        if (!artwork) throw new NotFoundException();
        if (artwork.version !== version) versionConflict();
        if (artwork.status !== 'pending_review') conflict();
        const profile = await tx.artistProfile.findUniqueOrThrow({ where: { id: artwork.artistProfileId },
          include: { user: { include: { capabilities: true } } } });
        if (profile.userId === reviewer.id) throw new ForbiddenException();
        const approving = body.action === 'approve';
        if (approving) {
          if (profile.verificationStatus !== 'approved' || !profile.publishedAt || profile.user.status !== 'active' ||
            profile.user.deletedAt || !profile.user.capabilities.some(({ capability }) => capability === 'artist')) conflict();
          await this.completeListing(tx, artwork);
        }
        const now = new Date();
        const status = approving ? 'published' : 'draft';
        await this.updateVersion(tx, artwork, version, { status, publishedAt: approving ? now : null, submittedAt: null });
        const decision = await tx.artworkModeration.create({
          data: { publicId: publicId('amr'), artworkId: artwork.id, reviewedVersion: version, reviewerId: reviewer.id,
            action: body.action, reason: body.reason, requestId: actor.requestId, decidedAt: now },
        });
        if (approving) {
          await tx.artworkSearchDocument.createMany({
            data: (['ar', 'en'] as const).map((locale) => {
              const content = localized(artwork, locale);
              return { artworkId: artwork.id, locale, title: searchText(content.title),
                text: searchText([content.title, content.description, artwork.medium, ...artwork.materials,
                  ...artwork.tags.map(({ tag }) => tag.slug),
                  ...artwork.categories.map(({ category }) => category.translations.find((value) => value.locale === locale)?.name ?? category.name),
                ].filter(Boolean).join(' ')) };
            }),
          });
        }
        return { id, status, version: version + 1, decision: { id: decision.publicId, action: body.action, decidedAt: now.toISOString() } };
      });
    });
  }
}
