import { BadRequestException, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Credentials, fixedEqual } from './credentials.js';
import type { SessionGrant } from './auth.service.js';
import type { SessionDto } from './dto.js';
import { ACCESS_SECONDS, IDENTITY_CONFIG, REFRESH_PATTERN, type IdentityConfig } from './policy.js';

export type AuthTransport = 'web' | 'mobile';

const refreshCookie = '__Host-fannan-refresh';
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' } as const;
const idempotencyKeyPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{15,127}$/;

export function sourceIp(request: Request): string {
  return request.ip ?? request.socket.remoteAddress ?? 'unknown';
}

@Injectable()
export class CredentialTransport {
  constructor(
    @Inject(IDENTITY_CONFIG) private readonly config: IdentityConfig,
    private readonly credentials: Credentials,
  ) {}

  resolve(request: Request, response: Response): AuthTransport {
    response.setHeader('Cache-Control', 'no-store');
    const mode = request.get('X-Auth-Transport');
    if (mode === 'web') {
      const origin = request.get('Origin');
      if (!origin || !this.config.webOrigins.includes(origin) ||
        !fixedEqual(request.get('X-Fannan-Web-Bff-Key') ?? '', this.config.webBffKey)) {
        throw new ForbiddenException();
      }
      return mode;
    }
    if (mode === 'mobile') {
      if (request.get('Origin') || request.get('Sec-Fetch-Site') ||
        request.get('Cookie') || request.get('X-Fannan-Web-Bff-Key')) throw new ForbiddenException();
      return mode;
    }
    throw new BadRequestException();
  }

  registrationKey(request: Request): string {
    const key = request.get('Idempotency-Key');
    if (!key || !idempotencyKeyPattern.test(key)) throw new BadRequestException();
    return key;
  }

  presentedRefresh(request: Request, mode: AuthTransport, bodyToken: string | undefined, allowEmptyWeb = false): string | undefined {
    if (mode === 'mobile') {
      if (!bodyToken) throw new UnauthorizedException();
      return bodyToken;
    }
    if (bodyToken !== undefined) throw new BadRequestException();
    const cookies = (request.headers.cookie ?? '').split(';').map((cookie) => cookie.trim());
    const tokens = cookies.filter((cookie) => cookie.startsWith(refreshCookie + '='));
    if (tokens.length === 0 && allowEmptyWeb) return undefined;
    const token = tokens[0]?.slice(refreshCookie.length + 1);
    if (tokens.length !== 1 || !token || !REFRESH_PATTERN.test(token)) throw new UnauthorizedException();
    return token;
  }

  async writeGrant(response: Response, mode: AuthTransport, grant: SessionGrant): Promise<SessionDto> {
    const accessToken = await this.credentials.issueAccess(grant.user.publicId, grant.session.publicId, grant.issuedAt);
    if (mode === 'web') {
      response.cookie(refreshCookie, grant.refresh, {
        ...cookieOptions,
        expires: grant.refreshExpiresAt,
      });
    }
    response.setHeader('X-Device-Id', this.credentials.deviceToken(grant.session.deviceId));
    const elapsed = Math.max(0, Math.floor(Date.now() / 1_000) - Math.floor(grant.issuedAt.getTime() / 1_000));
    return {
      accessToken,
      expiresIn: Math.max(0, ACCESS_SECONDS - elapsed),
      ...(mode === 'mobile' ? { refreshToken: grant.refresh } : {}),
      user: { id: grant.user.publicId, roles: grant.user.roles },
    };
  }

  clear(response: Response, mode: AuthTransport): void {
    if (mode === 'web') response.clearCookie(refreshCookie, cookieOptions);
  }
}
