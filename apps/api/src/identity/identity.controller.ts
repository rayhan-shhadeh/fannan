import {
  Body, Controller, Get, HttpCode, Post, Req, Res, UnauthorizedException, UseGuards, applyDecorators,
} from '@nestjs/common';
import {
  ApiBearerAuth, ApiCreatedResponse, ApiHeader, ApiNoContentResponse, ApiOkResponse, ApiResponse, ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiErrorEnvelope } from '../http/api-error.js';
import { IdentityAccessGuard, type IdentityRequest } from './access.guard.js';
import { AuthService } from './auth.service.js';
import { LoginDto, RefreshDto, RegisterDto, SelfProfileDto, SessionDto } from './dto.js';
import { CredentialTransport, sourceIp } from './transport.js';

function authErrors(...statuses: number[]) {
  return applyDecorators(...statuses.map((status) => ApiResponse({ status, type: ApiErrorEnvelope })));
}

function requestIdentity(request: Request, response: Response) {
  return {
    ip: sourceIp(request),
    deviceToken: request.get('X-Device-Id'),
    requestId: String(response.getHeader('X-Request-Id')),
  };
}

@ApiTags('Authentication')
@ApiHeader({ name: 'X-Auth-Transport', required: true, description: 'mobile or web (trusted Next.js BFF).' })
@ApiHeader({ name: 'X-Device-Id', required: false, description: 'Previously issued signed device signal.' })
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly transport: CredentialTransport) {}

  @Post('register')
  @ApiCreatedResponse({ type: SessionDto })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @authErrors(400, 403, 409, 422, 429, 503)
  async register(@Body() body: RegisterDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const mode = this.transport.resolve(request, response);
    const grant = await this.auth.register(body, this.transport.registrationKey(request), mode, requestIdentity(request, response));
    return this.transport.writeGrant(response, mode, grant);
  }

  @Post('login')
  @HttpCode(200)
  @ApiOkResponse({ type: SessionDto })
  @authErrors(400, 401, 403, 422, 429, 503)
  async login(@Body() body: LoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const mode = this.transport.resolve(request, response);
    const grant = await this.auth.login(body.email, body.password, requestIdentity(request, response));
    return this.transport.writeGrant(response, mode, grant);
  }

  @Post('refresh')
  @HttpCode(200)
  @ApiOkResponse({ type: SessionDto })
  @authErrors(400, 401, 403, 422, 429, 503)
  async refresh(@Body() body: RefreshDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const mode = this.transport.resolve(request, response);
    const token = this.transport.presentedRefresh(request, mode, body.refreshToken);
    if (!token) throw new UnauthorizedException();
    const grant = await this.auth.refresh(token, requestIdentity(request, response));
    return this.transport.writeGrant(response, mode, grant);
  }

  @Post('logout')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Session revoked or already signed out.' })
  @authErrors(400, 401, 403, 422, 429, 503)
  async logout(@Body() body: RefreshDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const mode = this.transport.resolve(request, response);
    const token = this.transport.presentedRefresh(request, mode, body.refreshToken, true);
    await this.auth.logout(token, requestIdentity(request, response));
    this.transport.clear(response, mode);
  }
}

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  @Get('me')
  @UseGuards(IdentityAccessGuard)
  @ApiOkResponse({ type: SelfProfileDto })
  @authErrors(401, 429, 503)
  me(@Req() request: IdentityRequest): SelfProfileDto {
    if (!request.principal) throw new UnauthorizedException();
    return request.principal.profile;
  }
}
