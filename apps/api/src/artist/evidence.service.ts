import { createHash, randomUUID } from 'node:crypto';
import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { ApiProblem } from '../http/api-error.js';
import type { ArtistEvidence, PrivateImagePurpose, Prisma } from '../generated/prisma/client.js';
import { EvidenceObjectStore, EvidenceScanner, InvalidEvidence, normalizeEvidence, UPLOAD_SECONDS } from './evidence-infrastructure.js';
import { artistCommand, lock, publicId, type Actor, type EvidenceMime } from './onboarding.js';

const retentionMs = 30 * 60_000;
const claimMs = 90_000;
const maxSlotsPerDay = 20;
const maxParallelVerifications = 4;

function prefix(purpose: PrivateImagePurpose): string {
  return purpose === 'application' ? 'artist-application' : 'artwork-preview';
}

export function quarantineKey(id: string, purpose: PrivateImagePurpose = 'application'): string {
  return prefix(purpose) + '/quarantine/' + id;
}

function allowedOwner(actor: Actor, purpose: PrivateImagePurpose): Prisma.UserWhereInput {
  const artwork = purpose === 'artwork';
  return {
    publicId: actor.publicId, status: 'active', deletedAt: null,
    capabilities: { some: { capability: artwork ? 'artist' : 'customer' } },
    artistProfile: artwork ? { is: { verificationStatus: 'approved' } } : undefined,
  };
}

function evidenceSummary(evidence: ArtistEvidence) {
  return { id: evidence.publicId, status: evidence.status, mimeType: evidence.mimeType, sizeBytes: evidence.sizeBytes };
}

function expired(): never {
  throw new ApiProblem(409, 'EVIDENCE_UPLOAD_EXPIRED', 'The evidence upload has expired');
}

@Injectable()
export class ArtistEvidenceService {
  private processing = 0;

  constructor(
    private readonly db: PrismaService,
    private readonly store: EvidenceObjectStore,
    private readonly scanner: EvidenceScanner,
  ) {}

  async slot(actor: Actor, key: string, mimeType: EvidenceMime, sizeBytes: number,
    purpose: PrivateImagePurpose = 'application', sha256?: string) {
    this.store.ensureConfigured();
    const ticket = await this.db.$transaction(async (tx) => {
      const user = await tx.user.findFirst({
        where: allowedOwner(actor, purpose),
        select: { id: true },
      });
      if (!user) throw new NotFoundException();
      const operation = purpose === 'application' ? 'evidence-upload' : 'artwork-image-upload';
      const input = sha256 ? { mimeType, sizeBytes, sha256 } : { mimeType, sizeBytes };
      return artistCommand(tx, user.id, operation, key, input, async () => {
        await lock(tx, 'private-image-quota:' + purpose + ':' + user.id);
        const slots = await tx.artistEvidence.count({
          where: { ownerId: user.id, purpose, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
        });
        if (slots >= maxSlotsPerDay) throw new ApiProblem(429, 'RATE_LIMITED', 'Evidence upload quota reached', 3600);
        const row = await tx.artistEvidence.create({
          data: {
            publicId: publicId(purpose === 'application' ? 'ape' : 'ami'),
            ownerId: user.id, purpose, mimeType, sizeBytes, sourceSha256: sha256,
          },
        });
        return { id: row.publicId };
      });
    });
    const row = await this.owned(actor, ticket.id, purpose);
    if (row.status !== 'awaiting_upload') return evidenceSummary(row);
    const remaining = Math.floor((row.createdAt.getTime() + retentionMs - Date.now()) / 1000);
    if (remaining <= 0) expired();
    const expiresIn = Math.min(remaining, UPLOAD_SECONDS);
    const upload = await this.store.upload(quarantineKey(row.publicId, purpose), mimeType, sizeBytes, expiresIn);
    return { ...evidenceSummary(row), upload: { method: 'POST', ...upload, expiresIn } };
  }

  private async owned(actor: Actor, id: string, purpose: PrivateImagePurpose): Promise<ArtistEvidence> {
    const row = await this.db.artistEvidence.findFirst({
      where: { publicId: id, purpose, owner: allowedOwner(actor, purpose) },
    });
    if (!row) throw new NotFoundException();
    return row;
  }

  private async unavailableClaim(actor: Actor, id: string, purpose: PrivateImagePurpose) {
    const latest = await this.owned(actor, id, purpose);
    if (latest.status === 'ready') return evidenceSummary(latest);
    if (latest.status === 'rejected') throw new InvalidEvidence();
    throw new ApiProblem(409, 'EVIDENCE_VERIFICATION_IN_PROGRESS', 'Evidence verification is in progress');
  }

  async complete(actor: Actor, id: string, purpose: PrivateImagePurpose = 'application') {
    const row = await this.owned(actor, id, purpose);
    if (row.status === 'ready') return evidenceSummary(row);
    if (row.status === 'rejected') throw new InvalidEvidence();
    const now = new Date();
    if (row.createdAt.getTime() + retentionMs <= now.getTime()) expired();
    if (this.processing >= maxParallelVerifications) throw new ServiceUnavailableException();
    this.processing++;
    try {
      const claimId = randomUUID();
      const claimed = await this.db.artistEvidence.updateMany({
        where: {
          id: row.id,
          OR: [{ status: 'awaiting_upload' }, { status: 'verifying', claimUntil: { lte: now } }],
        },
        data: { status: 'verifying', claimId, claimUntil: new Date(now.getTime() + claimMs) },
      });
      if (!claimed.count) return this.unavailableClaim(actor, id, purpose);
      const quarantine = quarantineKey(id, purpose);
      const readyKey = prefix(purpose) + '/ready/' + id + '/' + claimId + '.webp';
      try {
        const mimeType = row.mimeType as EvidenceMime;
        const raw = await this.store.readQuarantine(quarantine, mimeType, row.sizeBytes);
        if (row.sourceSha256 && createHash('sha256').update(raw).digest('hex') !== row.sourceSha256) {
          throw new InvalidEvidence();
        }
        await this.scanner.assertClean(raw);
        await this.store.writePrivate(readyKey, await normalizeEvidence(raw, mimeType));
      } catch (error) {
        const rejected = error instanceof InvalidEvidence;
        await this.db.artistEvidence.updateMany({
          where: { id: row.id, claimId },
          data: { status: rejected ? 'rejected' : 'awaiting_upload', claimId: null, claimUntil: null },
        });
        if (rejected) await this.store.discardQuarantine(quarantine);
        throw error;
      }
      const saved = await this.db.artistEvidence.updateMany({
        where: { id: row.id, claimId },
        data: { status: 'ready', readyKey, readyAt: new Date(), claimId: null, claimUntil: null },
      });
      if (!saved.count) return this.unavailableClaim(actor, id, purpose);
      await this.store.discardQuarantine(quarantine);
      return evidenceSummary({ ...row, status: 'ready' });
    } finally {
      this.processing--;
    }
  }
}
