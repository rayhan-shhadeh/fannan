import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Algorithm, hash, verify } from '@node-rs/argon2';
import { SignJWT, jwtVerify } from 'jose';
import { ACCESS_SECONDS, DEVICE_PATTERN, IDENTITY_CONFIG, type IdentityConfig } from './policy.js';

const accessIssuer = 'fannan-api';
const accessAudience = 'fannan-api:v1';
const argonOptions = { algorithm: Algorithm.Argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 };
const publicUserPattern = /^usr_[A-Za-z0-9_-]{22}$/;
const publicSessionPattern = /^ses_[A-Za-z0-9_-]{22}$/;

export function opaqueId(prefix: 'usr' | 'ses'): string {
  return prefix + '_' + randomBytes(16).toString('base64url');
}

export function fixedEqual(left: string, right: string): boolean {
  const observed = Buffer.from(left);
  const expected = Buffer.from(right);
  return observed.length === expected.length && timingSafeEqual(observed, expected);
}

export function tokenHash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hashPassword(password: string): Promise<string> {
  return hash(password, argonOptions);
}

const dummyPasswordHash = hashPassword(randomBytes(32).toString('base64url'));

export async function verifyPassword(password: string, storedHash?: string): Promise<boolean> {
  const matches = await verify(storedHash ?? await dummyPasswordHash, password);
  return Boolean(storedHash && matches);
}

@Injectable()
export class Credentials {
  constructor(@Inject(IDENTITY_CONFIG) private readonly config: IdentityConfig) {}

  private mac(purpose: string, value: string): Buffer {
    return createHmac('sha256', this.config.tokenKey).update(purpose + '\0').update(value).digest();
  }

  digest(purpose: string, value: string): string {
    return this.mac(purpose, value).toString('hex');
  }

  refreshFor(id: string): string {
    return this.mac('refresh-token', id).toString('base64url');
  }

  deviceToken(id: string): string {
    return id + '.' + this.mac('device', id).toString('base64url');
  }

  verifiedDevice(value: string | undefined): string | undefined {
    if (!value || !DEVICE_PATTERN.test(value)) return undefined;
    const id = value.slice(0, 36);
    return fixedEqual(value, this.deviceToken(id)) ? id : undefined;
  }

  newDevice(value: string | undefined): string {
    return this.verifiedDevice(value) ?? randomUUID();
  }

  issueAccess(userId: string, sessionId: string, date: Date): Promise<string> {
    const issuedAt = Math.floor(date.getTime() / 1_000);
    return new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setIssuer(accessIssuer)
      .setAudience(accessAudience)
      .setSubject(userId)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + ACCESS_SECONDS)
      .sign(this.config.accessKey);
  }

  async accessClaims(token: string): Promise<{ userId: string; sessionId: string } | null> {
    try {
      const { payload } = await jwtVerify(token, this.config.accessKey, {
        algorithms: ['HS256'],
        issuer: accessIssuer,
        audience: accessAudience,
        typ: 'JWT',
        maxTokenAge: ACCESS_SECONDS,
        requiredClaims: ['sub', 'iat', 'exp', 'sid'],
      });
      if (!payload.sub || !publicUserPattern.test(payload.sub) ||
        typeof payload.sid !== 'string' || !publicSessionPattern.test(payload.sid)) return null;
      return { userId: payload.sub, sessionId: payload.sid };
    } catch {
      return null;
    }
  }
}
