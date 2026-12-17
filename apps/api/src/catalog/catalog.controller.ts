import {
  applyDecorators, Body, Controller, Get, Header, HttpCode, NotFoundException, Param, Patch, Post, Query, Req, Res, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ArtistEvidenceService } from '../artist/evidence.service.js';
import { actor, commandKey, etag, expectedVersion } from '../artist/onboarding.js';
import { IdentityAccessGuard, IdentityRate, RequirePermissions, type IdentityRequest } from '../identity/access.guard.js';
import type { RateOperation } from '../identity/policy.js';
import { IdentityRateLimiter } from '../identity/rate-limiter.js';
import { sourceIp } from '../identity/transport.js';
import {
  ArtworkDecisionDto, catalogModerate, CatalogQueryDto, CategoryQueryDto, CATEGORY_ID, CreateArtworkDto,
  EditArtworkDto, IMAGE_ID, LocaleDto, PageDto, PRODUCT_ID, SearchQueryDto, StockDto, UploadArtworkDto,
} from './catalog.dto.js';
import { CatalogService } from './catalog.service.js';
import { resolveLocale, ownArtwork } from './catalog.shared.js';
import { DiscoveryService } from './discovery.service.js';

const secured = (operation: RateOperation) => applyDecorators(UseGuards(IdentityAccessGuard), ApiBearerAuth(), IdentityRate(operation));
const command = () => applyDecorators(
  ApiHeader({ name: 'Idempotency-Key', required: true }), ApiHeader({ name: 'If-Match', required: true, example: '"1"' }),
);
const privateRead = () => Header('Cache-Control', 'no-store');
function resourceId(value: string, pattern: RegExp) {
  if (!pattern.test(value)) throw new NotFoundException();
  return value;
}

@ApiTags('Artist catalog')
@Controller('artists/me/products')
export class ArtistCatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Post()
  @secured('catalog_write')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async create(@Body() body: CreateArtworkDto, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.catalog.create(actor(req, res, true), commandKey(req), body);
    etag(res, result);
    return result;
  }

  @Get()
  @secured('catalog_read')
  list(@Query() page: PageDto, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.catalog.listOwn(actor(req, res, true), page);
  }

  @Get(':id')
  @secured('catalog_read')
  async one(@Param('id') id: string, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.catalog.getOwn(actor(req, res, true), resourceId(id, PRODUCT_ID));
    etag(res, result);
    return result;
  }

  @Patch(':id')
  @secured('catalog_write')
  @ApiHeader({ name: 'If-Match', required: true, example: '"1"' })
  async edit(@Param('id') id: string, @Body() body: EditArtworkDto, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.catalog.edit(actor(req, res, true), resourceId(id, PRODUCT_ID), expectedVersion(req), body);
    etag(res, result);
    return result;
  }
}

@ApiTags('Catalog')
@Controller('products')
export class ProductsController {
  constructor(private readonly catalog: CatalogService, private readonly discovery: DiscoveryService,
    private readonly limiter: IdentityRateLimiter) {}

  @Get()
  @privateRead()
  async list(@Query() query: CatalogQueryDto, @Req() req: IdentityRequest) {
    await this.limiter.limit('catalog_read', { ip: sourceIp(req) });
    return this.discovery.browse(query, resolveLocale(query.locale, req.get('Accept-Language')));
  }

  @Get(':id')
  @privateRead()
  async detail(@Param('id') id: string, @Query() query: LocaleDto, @Req() req: IdentityRequest) {
    await this.limiter.limit('catalog_read', { ip: sourceIp(req) });
    return this.discovery.publicDetail(resourceId(id, PRODUCT_ID), resolveLocale(query.locale, req.get('Accept-Language')));
  }

  @Post(':id/publish')
  @HttpCode(202)
  @secured('catalog_write')
  @command()
  publish(@Param('id') id: string, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.transition('publish', id, req, res);
  }

  @Post(':id/hide')
  @HttpCode(200)
  @secured('catalog_write')
  @command()
  hide(@Param('id') id: string, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.transition('hide', id, req, res);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @secured('catalog_write')
  @command()
  archive(@Param('id') id: string, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.transition('archive', id, req, res);
  }

  @Post(':id/availability')
  @HttpCode(200)
  @secured('catalog_write')
  @command()
  async stock(@Param('id') id: string, @Body() body: StockDto, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.catalog.stock(actor(req, res, true), resourceId(id, PRODUCT_ID), expectedVersion(req), commandKey(req), body);
    etag(res, result);
    return result;
  }

  private async transition(action: 'publish' | 'hide' | 'archive', id: string, req: IdentityRequest, res: Response) {
    const result = await this.catalog.transition(actor(req, res, true), resourceId(id, PRODUCT_ID), expectedVersion(req), commandKey(req), action);
    etag(res, result);
    if (action === 'publish') res.setHeader('Location', '/api/v1/artists/me/products/' + result.id);
    return result;
  }
}

@ApiTags('Artwork media')
@Controller('media')
export class ArtworkMediaController {
  constructor(private readonly images: ArtistEvidenceService, private readonly discovery: DiscoveryService,
    private readonly limiter: IdentityRateLimiter) {}

  @Post('uploads')
  @secured('artist_media')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  start(@Body() body: UploadArtworkDto, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.images.slot(actor(req, res, true), commandKey(req), body.mimeType, body.sizeBytes, 'artwork', body.sha256);
  }

  @Post('uploads/:id/complete')
  @HttpCode(200)
  @secured('artist_media')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  complete(@Param('id') id: string, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    commandKey(req);
    return this.images.complete(actor(req, res, true), resourceId(id, IMAGE_ID), 'artwork');
  }

  @Get(':id')
  @privateRead()
  async publicMedia(@Param('id') id: string, @Req() req: IdentityRequest) {
    await this.limiter.limit('catalog_read', { ip: sourceIp(req) });
    return this.discovery.publicMedia(resourceId(id, IMAGE_ID));
  }
}

@ApiTags('Artwork media')
@Controller('artists/me/media')
export class ArtistArtworkMediaController {
  constructor(private readonly discovery: DiscoveryService) {}

  @Get(':id')
  @secured('artist_media')
  detail(@Param('id') id: string, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.discovery.ownedMedia(actor(req, res, true), resourceId(id, IMAGE_ID));
  }
}

@ApiTags('Artwork moderation')
@Controller('admin/products')
@ApiBearerAuth()
@UseGuards(IdentityAccessGuard)
@IdentityRate('catalog_staff')
@RequirePermissions(catalogModerate)
export class ArtworkModerationController {
  constructor(private readonly catalog: CatalogService, private readonly discovery: DiscoveryService) {}

  @Get()
  queue(@Query() query: PageDto) { return this.catalog.moderationQueue(query); }

  @Get(':id')
  async preview(@Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const row = await this.catalog.pendingPreview(resourceId(id, PRODUCT_ID));
    etag(res, row);
    return { ...ownArtwork(row), media: await this.discovery.preview(row) };
  }

  @Post(':id/moderate')
  @command()
  @HttpCode(200)
  async moderate(@Param('id') id: string, @Body() body: ArtworkDecisionDto, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.catalog.moderate(actor(req, res), resourceId(id, PRODUCT_ID), expectedVersion(req), commandKey(req), body);
    etag(res, result);
    return result;
  }
}

@ApiTags('Categories')
@Controller('categories')
export class CategoriesController {
  constructor(private readonly discovery: DiscoveryService, private readonly limiter: IdentityRateLimiter) {}

  @Get()
  @privateRead()
  async list(@Query() query: CategoryQueryDto, @Req() req: IdentityRequest) {
    await this.limiter.limit('catalog_read', { ip: sourceIp(req) });
    return this.discovery.categories(query, resolveLocale(query.locale, req.get('Accept-Language')));
  }

  @Get(':id')
  @privateRead()
  async detail(@Param('id') id: string, @Query() query: LocaleDto, @Req() req: IdentityRequest) {
    await this.limiter.limit('catalog_read', { ip: sourceIp(req) });
    return this.discovery.category(resourceId(id, CATEGORY_ID), resolveLocale(query.locale, req.get('Accept-Language')));
  }
}

@ApiTags('Search')
@Controller('search')
export class SearchController {
  constructor(private readonly discovery: DiscoveryService, private readonly limiter: IdentityRateLimiter) {}

  @Get()
  @privateRead()
  async search(@Query() query: SearchQueryDto, @Req() req: IdentityRequest) {
    await this.limiter.limit('catalog_read', { ip: sourceIp(req) });
    const { q, type, ...filters } = query;
    if (type === 'artist') return this.discovery.searchArtists(filters, q);
    return this.discovery.browse(filters, resolveLocale(query.locale, req.get('Accept-Language')), q);
  }

  @Get('suggestions')
  @privateRead()
  async suggestions(@Query() query: SearchQueryDto, @Req() req: IdentityRequest) {
    await this.limiter.limit('catalog_read', { ip: sourceIp(req) });
    const { q, type, ...filters } = query;
    const bounded = { ...filters, limit: Math.min(10, query.limit) };
    const suggestions = type === 'artist' ? await this.discovery.searchArtists(bounded, q) :
      await this.discovery.browse(bounded, resolveLocale(query.locale, req.get('Accept-Language')), q);
    return { data: suggestions.data.map(({ id, title }) => ({ id, title })), pagination: suggestions.pagination };
  }

  @Get('filters')
  @privateRead()
  async filters(@Query() query: LocaleDto, @Req() req: IdentityRequest) {
    await this.limiter.limit('catalog_read', { ip: sourceIp(req) });
    return this.discovery.filters(resolveLocale(query.locale, req.get('Accept-Language')));
  }
}
