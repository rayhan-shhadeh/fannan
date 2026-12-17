import { BadRequestException } from '@nestjs/common';
import type { Response } from 'express';
import type { IdentityRequest } from '../identity/access.guard.js';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';

export function actor(request: IdentityRequest, response: Response, customer = false) {
  const principal = request.principal;
  if (!principal) throw new UnauthorizedException();
  if (customer && !principal.profile.roles.includes('customer')) throw new ForbiddenException();
  return { publicId: principal.profile.id, requestId: String(response.getHeader('X-Request-Id')) };
}

export function commandKey(request: IdentityRequest): string {
  const key = request.get('Idempotency-Key');
  if (!key || !/^[A-Za-z0-9][A-Za-z0-9._-]{15,127}$/.test(key)) throw new BadRequestException();
  return key;
}

export function etag(response: Response, data: { version: number }): void { response.setHeader('ETag', '"' + data.version + '"'); }
