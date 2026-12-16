import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import { ApiProblem } from '../http/api-error.js';
import type { IdentityRequest } from '../identity/access.guard.js';
import type { Prisma } from '../generated/prisma/client.js';

export const STAFF_READ = 'artist_applications.read';
export const STAFF_DECIDE = 'artist_applications.decide';
export const COOLDOWN_MS = 7 * 86_400_000;
export const EVIDENCE_MAX_BYTES = 10_000_000;
export const EVIDENCE_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type EvidenceMime = typeof EVIDENCE_MIMES[number];
export const EVIDENCE_ID = /^ape_[A-Za-z0-9_-]{22}$/;
export const APPLICATION_ID = /^apa_[A-Za-z0-9_-]{22}$/;
export const PROFILE_ID = /^art_[A-Za-z0-9_-]{22}$/;

export interface Actor {
  publicId: string;
  requestId: string;
}

export function actor(request: IdentityRequest, response: Response, customer = false): Actor {
  const principal = request.principal;
  if (!principal) throw new UnauthorizedException();
  if (customer && !principal.profile.roles.includes('customer')) throw new ForbiddenException();
  return { publicId: principal.profile.id, requestId: String(response.getHeader('X-Request-Id')) };
}

export function publicId(prefix: 'apa' | 'ape' | 'art' | 'ard' | 'ami' | 'prd' | 'amr' | 'ord' | 'pay' | 'shp'): string {
  return prefix + '_' + randomBytes(16).toString('base64url');
}

export function commandKey(request: IdentityRequest): string {
  const key = request.get('Idempotency-Key');
  if (!key || !/^[A-Za-z0-9][A-Za-z0-9._-]{15,127}$/.test(key)) throw new BadRequestException();
  return key;
}

export function expectedVersion(request: IdentityRequest): number {
  const match = /^"([1-9][0-9]{0,9})"$/.exec(request.get('If-Match') ?? '');
  const number = Number(match?.[1]);
  if (!Number.isInteger(number) || number >= 2_147_483_647) throw new BadRequestException();
  return number;
}

export function etag(response: Response, data: { version: number }): void {
  response.setHeader('ETag', '"' + data.version + '"');
}

export function transitionConflict(): never {
  throw new ApiProblem(409, 'APPLICATION_STATE_CONFLICT', 'Application is not in a state that allows this action');
}

export function versionConflict(): never {
  throw new ApiProblem(409, 'VERSION_CONFLICT', 'Resource version does not match');
}

export async function lock(tx: Prisma.TransactionClient, scope: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${scope}, 0))`;
}

function sha(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export async function artistCommand<T extends Prisma.InputJsonObject>(
  tx: Prisma.TransactionClient,
  actorId: string,
  operation: string,
  key: string,
  input: Prisma.InputJsonObject,
  perform: () => Promise<T>,
): Promise<T> {
  const keyDigest = sha(key);
  const fingerprint = sha(JSON.stringify(input));
  await lock(tx, ['artist-command', actorId, operation, keyDigest].join(':'));
  const existing = await tx.artistCommandReplay.findUnique({
    where: { actorId_operation_keyDigest: { actorId, operation, keyDigest } },
  });
  if (existing) {
    if (existing.fingerprint !== fingerprint) {
      throw new ApiProblem(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency key cannot be reused for this request');
    }
    // This operation stores only its own validated, serialized response.
    return existing.response as T;
  }
  const result = await perform();
  await tx.artistCommandReplay.create({ data: { actorId, operation, keyDigest, fingerprint, response: result } });
  return result;
}

export function cursorEncode(row: { publicId: string; submittedAt: Date }): string {
  return Buffer.from(JSON.stringify([row.submittedAt.toISOString(), row.publicId])).toString('base64url');
}

export function cursorDecode(cursor: string): { submittedAt: Date; publicId: string } {
  try {
    if (!/^[A-Za-z0-9_-]{1,160}$/.test(cursor)) throw new Error();
    const tuple: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (!Array.isArray(tuple) || tuple.length !== 2 || typeof tuple[0] !== 'string' ||
      typeof tuple[1] !== 'string' || !APPLICATION_ID.test(tuple[1])) throw new Error();
    const submittedAt = new Date(tuple[0]);
    if (submittedAt.toISOString() !== tuple[0]) throw new Error();
    return { submittedAt, publicId: tuple[1] };
  } catch {
    throw new ApiProblem(400, 'INVALID_CURSOR', 'Cursor is invalid');
  }
}
