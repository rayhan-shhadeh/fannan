import { randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma, type AuthSession, type AuthRefreshToken, type Capability } from '../generated/prisma/client.js';
import { ApiProblem } from '../http/api-error.js';
import { Credentials, fixedEqual, hashPassword, opaqueId, tokenHash, verifyPassword } from './credentials.js';
import { EMAIL_REUSE_HOLD_MS, REFRESH_IDLE_MS, REGISTER_REPLAY_MS, SESSION_MS, type RateOperation } from './policy.js';
import { IdentityRateLimiter } from './rate-limiter.js';

interface RequestIdentity {
  ip: string;
  deviceToken?: string;
  requestId: string;
}

export interface Registration {
  email: string;
  password: string;
  displayName: string;
}

interface AuthUser {
  publicId: string;
  roles: Capability[];
}

export interface SessionGrant {
  user: AuthUser;
  session: AuthSession;
  issuedAt: Date;
  refresh: string;
  refreshExpiresAt: Date;
}

export interface Principal {
  profile: {
    id: string;
    displayName: string;
    bio: string | null;
    avatarMediaId: null;
    locale: string | null;
    timezone: string | null;
    roles: Capability[];
  };
  permissions: string[];
}

const rolesInclude = { capabilities: { select: { capability: true }, orderBy: { capability: 'asc' } } } as const;
const principalUserSelect = {
  publicId: true, displayName: true, bio: true, timezone: true, preferredLocale: true,
  ...rolesInclude,
  permissions: { select: { permission: true } },
} as const;

function accountUnavailable(): ApiProblem {
  return new ApiProblem(409, 'EMAIL_UNAVAILABLE', 'Email address is unavailable');
}

function replayConflict(): ApiProblem {
  return new ApiProblem(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency key cannot be reused for this request');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: PrismaService,
    private readonly credentials: Credentials,
    private readonly limiter: IdentityRateLimiter,
  ) {}

  private deviceScope(context: RequestIdentity): string {
    // Anonymous devices share a bounded network bucket until the API issues a signed device signal.
    return this.credentials.verifiedDevice(context.deviceToken) ?? 'anonymous:' + context.ip;
  }

  private async mintRefresh(tx: Prisma.TransactionClient, session: AuthSession, now: Date) {
    const id = randomUUID();
    const raw = this.credentials.refreshFor(id);
    const expiresAt = new Date(Math.min(session.expiresAt.getTime(), now.getTime() + REFRESH_IDLE_MS));
    await tx.authRefreshToken.create({
      data: { id, sessionId: session.id, tokenHash: tokenHash(raw), createdAt: now, expiresAt },
    });
    return { raw, expiresAt };
  }

  private async startSession(
    tx: Prisma.TransactionClient, userId: string, deviceId: string, now: Date,
  ) {
    const session = await tx.authSession.create({
      data: {
        publicId: opaqueId('ses'), userId, deviceId, createdAt: now,
        expiresAt: new Date(now.getTime() + SESSION_MS),
      },
    });
    return { session, refresh: await this.mintRefresh(tx, session, now) };
  }

  private async registrationReplay(
    tx: Prisma.TransactionClient, keyHash: string, fingerprint: string, now: Date,
  ): Promise<SessionGrant | null> {
    const previous = await tx.registrationReplay.findUnique({ where: { keyHash } });
    if (!previous) return null;
    if (!fixedEqual(previous.requestFingerprint, fingerprint)) throw replayConflict();
    if (previous.expiresAt <= now) throw new ApiProblem(409, 'REGISTRATION_REPLAY_UNAVAILABLE', 'Registration replay expired');

    await tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${previous.sessionId}::uuid FOR UPDATE`;
    const session = await tx.authSession.findFirst({
      where: { id: previous.sessionId, revokedAt: null, user: { status: 'active', deletedAt: null } },
      include: {
        user: { select: { publicId: true, ...rolesInclude } },
        refreshTokens: { orderBy: { createdAt: 'asc' }, take: 2 },
      },
    });
    const token = session?.refreshTokens[0];
    if (!session || session.expiresAt <= now || session.refreshTokens.length !== 1
      || !token || token.consumedAt || token.expiresAt <= now) {
      throw new ApiProblem(409, 'REGISTRATION_REPLAY_UNAVAILABLE', 'Registration replay is no longer available');
    }
    const raw = this.credentials.refreshFor(token.id);
    if (!fixedEqual(token.tokenHash, tokenHash(raw))) throw replayConflict();
    return {
      user: { publicId: session.user.publicId, roles: session.user.capabilities.map(({ capability }) => capability) },
      session, issuedAt: session.createdAt, refresh: raw, refreshExpiresAt: token.expiresAt,
    };
  }

  async register(input: Registration, key: string, transport: 'web' | 'mobile', context: RequestIdentity): Promise<SessionGrant> {
    await this.limiter.limit('register', {
      ip: context.ip, account: input.email, device: this.deviceScope(context),
    });
    const keyHash = this.credentials.digest('registration-key', key);
    const fingerprint = this.credentials.digest(
      'registration-request', JSON.stringify([transport, input.email, input.displayName, input.password]),
    );
    // Keep expensive hashing outside the transaction. The key and email locks serialize retries and signups.
    const existingKey = await this.db.registrationReplay.findUnique({ where: { keyHash }, select: { keyHash: true } });
    const passwordHash = existingKey ? undefined : await hashPassword(input.password);

    try {
      return await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'registration:' + keyHash}, 0))`;
        const replay = await this.registrationReplay(tx, keyHash, fingerprint, new Date());
        if (replay) return replay;
        if (!passwordHash) throw replayConflict();

        await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'email:' + input.email}, 0))`;
        const now = new Date();
        const duplicate = await tx.user.findFirst({
          where: {
            email: input.email,
            OR: [{ deletedAt: null }, { deletedAt: { gt: new Date(now.getTime() - EMAIL_REUSE_HOLD_MS) } }],
          },
          select: { id: true },
        });
        if (duplicate) throw accountUnavailable();

        const user = await tx.user.create({
          data: {
            publicId: opaqueId('usr'), email: input.email, passwordHash, displayName: input.displayName,
            customerProfile: { create: {} }, capabilities: { create: { capability: 'customer' } },
          },
          select: { id: true, publicId: true },
        });
        const { session, refresh } = await this.startSession(tx, user.id, this.credentials.newDevice(context.deviceToken), now);
        await tx.registrationReplay.create({
          data: { keyHash, requestFingerprint: fingerprint, sessionId: session.id, expiresAt: new Date(now.getTime() + REGISTER_REPLAY_MS) },
        });
        await tx.authAuditEvent.create({ data: { event: 'registered', userId: user.id, requestId: context.requestId } });
        return {
          user: { publicId: user.publicId, roles: ['customer'] },
          session, issuedAt: now, refresh: refresh.raw, refreshExpiresAt: refresh.expiresAt,
        };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const target = error.meta?.target;
        if (Array.isArray(target) && target.includes('email')) throw accountUnavailable();
      }
      throw error;
    }
  }

  async login(email: string, password: string, context: RequestIdentity): Promise<SessionGrant> {
    await this.limiter.limit('login', { ip: context.ip, account: email, device: this.deviceScope(context) });
    await this.limiter.checkLogin(email);
    const candidate = await this.db.user.findFirst({
      where: { email, deletedAt: null, status: 'active' },
      select: { id: true, passwordHash: true },
    });
    if (!await verifyPassword(password, candidate?.passwordHash) || !candidate) {
      await this.limiter.failedLogin(email);
      await this.db.authAuditEvent.create({ data: { event: 'sign_in_failed', requestId: context.requestId } });
      throw new UnauthorizedException();
    }
    await this.limiter.successfulLogin(email);

    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${candidate.id}::uuid FOR UPDATE`;
      const user = await tx.user.findFirst({
        where: { id: candidate.id, passwordHash: candidate.passwordHash, status: 'active', deletedAt: null },
        select: { id: true, publicId: true, ...rolesInclude },
      });
      if (!user) throw new UnauthorizedException();
      const now = new Date();
      const { session, refresh } = await this.startSession(tx, user.id, this.credentials.newDevice(context.deviceToken), now);
      await tx.authAuditEvent.create({ data: { event: 'signed_in', userId: user.id, requestId: context.requestId } });
      return {
        user: { publicId: user.publicId, roles: user.capabilities.map(({ capability }) => capability) },
        session, issuedAt: now, refresh: refresh.raw, refreshExpiresAt: refresh.expiresAt,
      };
    });
  }

  private async findRefresh(raw: string, operation: 'refresh' | 'logout', context: RequestIdentity) {
    await this.limiter.limit(operation, { ip: context.ip });
    const token = await this.db.authRefreshToken.findUnique({
      where: { tokenHash: tokenHash(raw) },
      include: { session: { select: { userId: true, deviceId: true, user: { select: { email: true } } } } },
    });
    await this.limiter.limit(operation, {
      account: token?.session.user.email ?? 'anonymous:' + context.ip,
      device: token?.session.deviceId ?? this.deviceScope(context),
    });
    return token;
  }

  private lockSession(tx: Prisma.TransactionClient, token: AuthRefreshToken) {
    return tx.$queryRaw`SELECT id FROM auth_sessions WHERE id = ${token.sessionId}::uuid FOR UPDATE`;
  }

  async refresh(raw: string, context: RequestIdentity): Promise<SessionGrant> {
    const previous = await this.findRefresh(raw, 'refresh', context);
    if (!previous) throw new UnauthorizedException();

    const grant = await this.db.$transaction(async (tx) => {
      await this.lockSession(tx, previous);
      const token = await tx.authRefreshToken.findUnique({
        where: { id: previous.id },
        include: { session: { include: { user: { select: { publicId: true, status: true, deletedAt: true, ...rolesInclude } } } } },
      });
      const now = new Date();
      if (!token || token.session.revokedAt || token.session.expiresAt <= now) return null;
      if (token.consumedAt) {
        await tx.authSession.update({ where: { id: token.sessionId }, data: { revokedAt: now } });
        await tx.authAuditEvent.create({
          data: { event: 'refresh_reused', userId: token.session.userId, requestId: context.requestId },
        });
        return null;
      }
      const { session } = token;
      if (token.expiresAt <= now || session.user.status !== 'active' || session.user.deletedAt) return null;
      await tx.authRefreshToken.update({ where: { id: token.id }, data: { consumedAt: now } });
      const next = await this.mintRefresh(tx, session, now);
      await tx.authAuditEvent.create({
        data: { event: 'refreshed', userId: session.userId, requestId: context.requestId },
      });
      return {
        user: { publicId: session.user.publicId, roles: session.user.capabilities.map(({ capability }) => capability) },
        session, issuedAt: now, refresh: next.raw, refreshExpiresAt: next.expiresAt,
      };
    });
    // A replay revocation must commit before returning an authentication error.
    if (!grant) throw new UnauthorizedException();
    return grant;
  }

  async logout(raw: string | undefined, context: RequestIdentity): Promise<void> {
    if (!raw) {
      await this.limiter.limit('logout', { ip: context.ip });
      return;
    }
    const previous = await this.findRefresh(raw, 'logout', context);
    if (!previous) return;

    await this.db.$transaction(async (tx) => {
      await this.lockSession(tx, previous);
      const now = new Date();
      const revoked = await tx.authSession.updateMany({
        where: { id: previous.sessionId, revokedAt: null },
        data: { revokedAt: now },
      });
      if (revoked.count > 0) {
        await tx.authAuditEvent.create({
          data: { event: 'signed_out', userId: previous.session.userId, requestId: context.requestId },
        });
      }
    });
  }

  async principal(accessToken: string, ip: string, operation: RateOperation = 'profile'): Promise<Principal> {
    await this.limiter.limit(operation, { ip });
    const claims = await this.credentials.accessClaims(accessToken);
    if (!claims) throw new UnauthorizedException();
    const now = new Date();
    const session = await this.db.authSession.findFirst({
      where: {
        publicId: claims.sessionId, revokedAt: null, expiresAt: { gt: now },
        user: { publicId: claims.userId, status: 'active', deletedAt: null },
        refreshTokens: { some: { consumedAt: null, expiresAt: { gt: now } } },
      },
      select: { deviceId: true, user: { select: { ...principalUserSelect, email: true } } },
    });
    if (!session) throw new UnauthorizedException();
    const { user } = session;
    await this.limiter.limit(operation, { account: user.email, device: session.deviceId });
    return {
      profile: {
        id: user.publicId, displayName: user.displayName, bio: user.bio, avatarMediaId: null,
        locale: user.preferredLocale, timezone: user.timezone,
        roles: user.capabilities.map(({ capability }) => capability),
      },
      permissions: user.permissions.map(({ permission }) => permission),
    };
  }
}
