import {
  applyDecorators, Body, Controller, Get, Header, HttpCode, NotFoundException, Param, Patch, Post, Query, Req, Res, UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { ArtistReviewAction } from '../generated/prisma/client.js';
import { PageDto } from '../catalog/catalog.dto.js';
import { IdentityAccessGuard, IdentityRate, RequirePermissions, type IdentityRequest } from '../identity/access.guard.js';
import type { RateOperation } from '../identity/policy.js';
import { IdentityRateLimiter } from '../identity/rate-limiter.js';
import { sourceIp } from '../identity/transport.js';
import { ArtistService } from './artist.service.js';
import {
  ApplicationSummaryDto, ArtistApplicationDto, ArtistProfileDto, OwnArtistProfileDto, ProfileUpdateDto, QueueQueryDto,
  PublicArtistPageDto, ReviewDecisionDto, ReviewResultDto, UploadEvidenceDto,
} from './dto.js';
import { ArtistEvidenceService } from './evidence.service.js';
import { actor, APPLICATION_ID, commandKey, etag, EVIDENCE_ID, expectedVersion, PROFILE_ID, STAFF_DECIDE, STAFF_READ } from './onboarding.js';

const secured = (operation: RateOperation) => applyDecorators(UseGuards(IdentityAccessGuard), ApiBearerAuth(), IdentityRate(operation));
const keyHeader = () => ApiHeader({ name: 'Idempotency-Key', required: true });
const versionHeader = () => ApiHeader({ name: 'If-Match', required: true, example: '"1"' });

function validateId(id: string, pattern: RegExp): string {
  if (!pattern.test(id)) throw new NotFoundException();
  return id;
}

@ApiTags('Artists')
@Controller('artists')
export class ArtistController {
  constructor(
    private readonly artists: ArtistService,
    private readonly evidence: ArtistEvidenceService,
    private readonly limiter: IdentityRateLimiter,
  ) {}

  @Post('me/evidence/uploads')
  @secured('artist_media')
  @keyHeader()
  @ApiCreatedResponse({ description: 'Private quarantine upload ticket.' })
  upload(@Body() body: UploadEvidenceDto, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.evidence.slot(actor(req, res, true), commandKey(req), body.mimeType, body.sizeBytes);
  }

  @Post('me/evidence/uploads/:id/complete')
  @secured('artist_media')
  @keyHeader()
  @HttpCode(200)
  @ApiOkResponse({ description: 'Verified private evidence metadata.' })
  complete(@Param('id') id: string, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    commandKey(req);
    return this.evidence.complete(actor(req, res, true), validateId(id, EVIDENCE_ID));
  }

  @Post('me/applications')
  @secured('artist_write')
  @keyHeader()
  @ApiCreatedResponse({ type: ApplicationSummaryDto })
  async submit(@Body() body: ArtistApplicationDto, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.artists.submit(actor(req, res, true), commandKey(req), body);
    etag(res, result);
    return result;
  }

  @Get('me/applications/current')
  @secured('artist_read')
  @ApiOkResponse({ description: 'The owner’s current application and applicant-facing decision.' })
  async current(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.artists.current(actor(req, res, true));
    etag(res, result);
    return result;
  }

  @Post('me/applications/:id/resubmit')
  @secured('artist_write')
  @keyHeader()
  @versionHeader()
  @HttpCode(200)
  @ApiOkResponse({ type: ApplicationSummaryDto })
  async resubmit(@Param('id') id: string, @Body() body: ArtistApplicationDto,
    @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.artists.resubmit(actor(req, res, true), validateId(id, APPLICATION_ID),
      expectedVersion(req), commandKey(req), body);
    etag(res, result);
    return result;
  }

  @Get('me')
  @secured('artist_read')
  @ApiOkResponse({ type: OwnArtistProfileDto })
  async mine(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.artists.mine(actor(req, res, true));
    etag(res, result);
    return result;
  }

  @Patch('me')
  @secured('artist_write')
  @versionHeader()
  @ApiOkResponse({ type: OwnArtistProfileDto })
  async edit(@Body() body: ProfileUpdateDto, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.artists.editProfile(actor(req, res, true), expectedVersion(req), body);
    etag(res, result);
    return result;
  }

  @Post('me/publish')
  @secured('artist_write')
  @keyHeader()
  @versionHeader()
  @HttpCode(200)
  @ApiOkResponse({ type: OwnArtistProfileDto })
  async publish(@Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.artists.publishProfile(actor(req, res, true), expectedVersion(req), commandKey(req));
    etag(res, result);
    return result;
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: PublicArtistPageDto })
  async publicDirectory(@Query() query: PageDto, @Req() req: IdentityRequest) {
    await this.limiter.limit('artist_public', { ip: sourceIp(req) });
    return this.artists.publicDirectory(query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiOkResponse({ type: ArtistProfileDto })
  async publicProfile(@Param('id') id: string, @Req() req: IdentityRequest) {
    await this.limiter.limit('artist_public', { ip: sourceIp(req) });
    return this.artists.publicProfile(validateId(id, PROFILE_ID));
  }
}

@ApiTags('Artist application review')
@Controller('admin/artist-applications')
@UseGuards(IdentityAccessGuard)
@ApiBearerAuth()
@IdentityRate('artist_staff')
export class ArtistReviewController {
  constructor(private readonly artists: ArtistService) {}

  @Get()
  @RequirePermissions(STAFF_READ)
  @ApiOkResponse({ description: 'Pending application queue, oldest first.' })
  queue(@Query() query: QueueQueryDto) {
    return this.artists.queue(query);
  }

  @Get(':id')
  @RequirePermissions(STAFF_READ)
  @ApiOkResponse({ description: 'Current submission, private evidence links and immutable review history.' })
  async detail(@Param('id') id: string, @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    const result = await this.artists.reviewDetail(actor(req, res), validateId(id, APPLICATION_ID));
    etag(res, result);
    return result;
  }

  @Post(':id/approve')
  @RequirePermissions(STAFF_DECIDE)
  @keyHeader()
  @versionHeader()
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewResultDto })
  approve(@Param('id') id: string, @Body() body: ReviewDecisionDto,
    @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.decide('approve', id, body, req, res);
  }

  @Post(':id/reject')
  @RequirePermissions(STAFF_DECIDE)
  @keyHeader()
  @versionHeader()
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewResultDto })
  reject(@Param('id') id: string, @Body() body: ReviewDecisionDto,
    @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.decide('reject', id, body, req, res);
  }

  @Post(':id/request-information')
  @RequirePermissions(STAFF_DECIDE)
  @keyHeader()
  @versionHeader()
  @HttpCode(200)
  @ApiOkResponse({ type: ReviewResultDto })
  information(@Param('id') id: string, @Body() body: ReviewDecisionDto,
    @Req() req: IdentityRequest, @Res({ passthrough: true }) res: Response) {
    return this.decide('request_information', id, body, req, res);
  }

  private async decide(action: ArtistReviewAction, id: string, body: ReviewDecisionDto, req: IdentityRequest, res: Response) {
    const result = await this.artists.decide(actor(req, res), validateId(id, APPLICATION_ID), action,
      expectedVersion(req), commandKey(req), body);
    etag(res, result);
    return result;
  }
}
