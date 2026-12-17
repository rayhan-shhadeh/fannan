import {
  ForbiddenException, Injectable, SetMetadata, UnauthorizedException, type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { AuthService, type Principal } from './auth.service.js';
import { sourceIp } from './transport.js';
import type { RateOperation } from './policy.js';

export interface IdentityRequest extends Request {
  principal?: Principal;
}

const permissionKey = Symbol('identity-permission');
export const RequirePermissions = (...permissions: string[]) => SetMetadata(permissionKey, permissions);
const rateKey = Symbol('identity-rate');
export const IdentityRate = (operation: RateOperation) => SetMetadata(rateKey, operation);

@Injectable()
export class IdentityAccessGuard implements CanActivate {
  constructor(private readonly auth: AuthService, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<IdentityRequest>();
    http.getResponse<Response>().setHeader('Cache-Control', 'no-store');
    const bearer = /^Bearer ([A-Za-z0-9_.-]{1,2048})$/i.exec(request.get('Authorization') ?? '')?.[1];
    if (!bearer) throw new UnauthorizedException();
    const operation = this.reflector.getAllAndOverride<RateOperation>(rateKey, [context.getHandler(), context.getClass()]);
    const principal = await this.auth.principal(bearer, sourceIp(request), operation);
    const permissions = this.reflector.getAllAndOverride<string[]>(permissionKey, [context.getHandler(), context.getClass()]);
    if (permissions?.length && (!principal.profile.roles.includes('admin') ||
      permissions.some((permission) => !principal.permissions.includes(permission)))) {
      throw new ForbiddenException();
    }
    request.principal = principal;
    return true;
  }
}
