import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type {
  ArtistApplication, ArtistApplicationStatus, ArtistProfile, ArtistReviewAction, Prisma,
} from '../generated/prisma/client.js';
import type { PageDto } from '../catalog/catalog.dto.js';
import { cursorDate, decodeCursor, eligibleArtist, encodeCursor, fingerprint } from '../catalog/catalog.shared.js';
import { ApiProblem } from '../http/api-error.js';
import type { ArtistApplicationDto, ProfileUpdateDto, QueueQueryDto, ReviewDecisionDto } from './dto.js';
import { EvidenceObjectStore } from './evidence-infrastructure.js';
import {
  artistCommand, COOLDOWN_MS, cursorDecode, cursorEncode, lock, PROFILE_ID, publicId, STAFF_DECIDE, STAFF_READ,
  transitionConflict, versionConflict, type Actor,
} from './onboarding.js';

const activeUser = { status: 'active', deletedAt: null } as const;
const revisionSelect = {
  id: true, number: true, displayName: true, statement: true, submittedAt: true,
  evidence: { orderBy: { position: 'asc' }, select: { evidence: { select: { publicId: true, readyKey: true } } } },
} as const;
const transitions = { approve: 'approved', reject: 'rejected', request_information: 'information_required' } as const;

function appSummary(row: Pick<ArtistApplication, 'publicId' | 'status' | 'version' | 'submittedAt'>) {
  return { id: row.publicId, status: row.status, version: row.version, submittedAt: row.submittedAt.toISOString() };
}

function profileView(profile: ArtistProfile) {
  return {
    id: profile.publicId, displayName: profile.displayName, slug: profile.slug, statement: profile.publicBio,
    location: profile.location, avatarMediaId: null, status: profile.verificationStatus, links: profile.links,
  };
}

function ownView(profile: ArtistProfile) {
  return {
    ...profileView(profile), version: profile.version,
    visibility: profile.publishedAt && profile.verificationStatus === 'approved' ? 'public' as const : 'private' as const,
  };
}

function applicationInput(input: ArtistApplicationDto) {
  return { displayName: input.displayName, statement: input.statement, portfolioMediaIds: input.portfolioMediaIds };
}

@Injectable()
export class ArtistService {
  constructor(private readonly db: PrismaService, private readonly store: EvidenceObjectStore) {}

  private async customer(tx: Prisma.TransactionClient, actor: Actor) {
    const user = await tx.user.findFirst({
      where: { ...activeUser, publicId: actor.publicId, capabilities: { some: { capability: 'customer' } } },
      select: { id: true },
    });
    if (!user) throw new ForbiddenException();
    return user.id;
  }

  private async staff(tx: Prisma.TransactionClient, actor: Actor, permission: string) {
    const user = await tx.user.findFirst({
      where: {
        ...activeUser, publicId: actor.publicId, capabilities: { some: { capability: 'admin' } },
        permissions: { some: { permission } },
      },
      select: { id: true },
    });
    if (!user) throw new ForbiddenException();
    return user.id;
  }

  private async revision(tx: Prisma.TransactionClient, applicationId: string, number: number,
    ownerId: string, input: ArtistApplicationDto,
  ): Promise<void> {
    const evidence = await tx.artistEvidence.findMany({
      where: { publicId: { in: input.portfolioMediaIds }, ownerId, purpose: 'application', status: 'ready', readyKey: { not: null } },
      select: { id: true, publicId: true },
    });
    const byPublicId = new Map(evidence.map((row) => [row.publicId, row.id]));
    const references = input.portfolioMediaIds.map((id, position) => {
      const evidenceId = byPublicId.get(id);
      if (!evidenceId) throw new ApiProblem(422, 'INVALID_APPLICATION_EVIDENCE', 'Application evidence is unavailable');
      return { evidenceId, position };
    });
    await tx.artistApplicationRevision.create({
      data: { applicationId, number, displayName: input.displayName, statement: input.statement,
        evidence: { createMany: { data: references } } },
    });
  }

  submit(actor: Actor, key: string, input: ArtistApplicationDto) {
    return this.db.$transaction(async (tx) => {
      const userId = await this.customer(tx, actor);
      return artistCommand(tx, userId, 'artist-submit', key, applicationInput(input), async () => {
        await lock(tx, 'artist-applicant:' + userId);
        let profile = await tx.artistProfile.findUnique({ where: { userId } });
        if (profile) {
          if (profile.verificationStatus !== 'not_applied' && profile.verificationStatus !== 'rejected') transitionConflict();
          const latest = await tx.artistApplication.findFirst({
            where: { artistProfileId: profile.id }, orderBy: [{ submittedAt: 'desc' }, { publicId: 'desc' }],
          });
          if (latest?.status === 'rejected' && latest.closedAt &&
            latest.closedAt.getTime() + COOLDOWN_MS > Date.now()) {
            throw new ApiProblem(409, 'APPLICATION_COOLDOWN', 'The reapplication cooldown is still active');
          }
          profile = await tx.artistProfile.update({
            where: { id: profile.id },
            data: { displayName: input.displayName, verificationStatus: 'pending', version: { increment: 1 } },
          });
        } else {
          const id = publicId('art');
          profile = await tx.artistProfile.create({
            data: {
              publicId: id, userId, displayName: input.displayName,
              slug: 'artist-' + id.slice(4), verificationStatus: 'pending',
            },
          });
        }
        const application = await tx.artistApplication.create({
          data: { publicId: publicId('apa'), artistProfileId: profile.id },
        });
        await this.revision(tx, application.id, 1, userId, input);
        return appSummary(application);
      });
    });
  }

  resubmit(actor: Actor, id: string, version: number, key: string, input: ArtistApplicationDto) {
    return this.db.$transaction(async (tx) => {
      const userId = await this.customer(tx, actor);
      return artistCommand(tx, userId, 'artist-resubmit:' + id, key, { version, ...applicationInput(input) }, async () => {
        const row = await tx.artistApplication.findFirst({
          where: { publicId: id, artistProfile: { userId, verificationStatus: 'pending' } },
          include: { revisions: { orderBy: { number: 'desc' }, take: 1, select: { number: true } } },
        });
        if (!row) {
          const owned = await tx.artistApplication.findFirst({ where: { publicId: id, artistProfile: { userId } }, select: { id: true } });
          if (owned) transitionConflict();
          throw new NotFoundException();
        }
        if (row.version !== version) versionConflict();
        if (row.status !== 'information_required') transitionConflict();
        const updated = await tx.artistApplication.updateMany({
          where: { id: row.id, version, status: 'information_required' },
          data: { status: 'pending', version: { increment: 1 } },
        });
        if (!updated.count) versionConflict();
        const lastRevision = row.revisions[0];
        if (!lastRevision) throw new NotFoundException();
        await this.revision(tx, row.id, lastRevision.number + 1, userId, input);
        return appSummary({ ...row, status: 'pending', version: version + 1 });
      });
    });
  }

  async current(actor: Actor) {
    const row = await this.db.artistApplication.findFirst({
      where: { artistProfile: { user: { ...activeUser, publicId: actor.publicId } } },
      orderBy: [{ submittedAt: 'desc' }, { publicId: 'desc' }],
      include: {
        revisions: { orderBy: { number: 'desc' }, take: 1, select: revisionSelect },
        decisions: { orderBy: { decidedAt: 'desc' }, take: 1, select: {
          action: true, applicantMessage: true, decidedAt: true, revisionId: true,
        } },
      },
    });
    const submission = row?.revisions[0];
    if (!row || !submission) throw new NotFoundException();
    const decision = row.decisions[0];
    return {
      ...appSummary(row),
      displayName: submission.displayName, statement: submission.statement,
      portfolioMediaIds: submission.evidence.map(({ evidence }) => evidence.publicId),
      revision: submission.number,
      decision: decision?.revisionId === submission.id ? {
        action: decision.action, applicantMessage: decision.applicantMessage, decidedAt: decision.decidedAt.toISOString(),
      } : null,
    };
  }

  async mine(actor: Actor) {
    const profile = await this.db.artistProfile.findFirst({
      where: { user: { ...activeUser, publicId: actor.publicId } },
    });
    if (!profile) throw new NotFoundException();
    return ownView(profile);
  }

  private async publishable(tx: Prisma.TransactionClient, actor: Actor) {
    const profile = await tx.artistProfile.findFirst({
      where: {
        user: { ...activeUser, publicId: actor.publicId, capabilities: { some: { capability: 'artist' } } },
        verificationStatus: 'approved',
      },
    });
    if (!profile) throw new ForbiddenException();
    return profile;
  }

  async editProfile(actor: Actor, version: number, input: ProfileUpdateDto) {
    if (Object.keys(input).filter((key) => input[key as keyof ProfileUpdateDto] !== undefined).length === 0) {
      throw new ApiProblem(422, 'VALIDATION_ERROR', 'Supply at least one editable profile field');
    }
    return this.db.$transaction(async (tx) => {
      const profile = await this.publishable(tx, actor);
      const updated = await tx.artistProfile.updateMany({
        where: { id: profile.id, version, verificationStatus: 'approved' },
        data: {
          displayName: input.displayName, publicBio: input.statement, location: input.location,
          links: input.links, version: { increment: 1 },
        },
      });
      if (!updated.count) versionConflict();
      return ownView(await tx.artistProfile.findUniqueOrThrow({ where: { id: profile.id } }));
    });
  }

  async publishProfile(actor: Actor, version: number, key: string) {
    return this.db.$transaction(async (tx) => {
      const profile = await this.publishable(tx, actor);
      return artistCommand(tx, profile.userId, 'artist-profile-publish', key, { version }, async () => {
        if (profile.version !== version) versionConflict();
        if (profile.publishedAt) return ownView(profile);
        const updated = await tx.artistProfile.updateMany({
          where: { id: profile.id, version, verificationStatus: 'approved', publishedAt: null },
          data: { publishedAt: new Date(), version: { increment: 1 } },
        });
        if (!updated.count) versionConflict();
        return ownView(await tx.artistProfile.findUniqueOrThrow({ where: { id: profile.id } }));
      });
    });
  }

  async publicProfile(id: string) {
    const profile = await this.db.artistProfile.findFirst({
      where: {
        publicId: id, publishedAt: { not: null }, verificationStatus: 'approved',
        user: { ...activeUser, capabilities: { some: { capability: 'artist' } } },
      },
    });
    if (!profile) throw new NotFoundException();
    return profileView(profile);
  }

  /**
   * Public artist directory. Visibility is the same rule as `publicProfile` (`eligibleArtist`), and each item is
   * mapped through the `profileView` allow-list, so nothing beyond `GET /artists/:id` is exposed.
   * Fixed order: newest published first, keyset-paginated with an opaque cursor.
   */
  async publicDirectory(query: PageDto) {
    const binding = fingerprint({ scope: 'artist-directory' });
    const cursor = query.cursor ? decodeCursor(query.cursor, binding, PROFILE_ID) : undefined;
    const after = cursor ? cursorDate(cursor.key) : undefined;
    const rows = await this.db.artistProfile.findMany({
      where: {
        ...eligibleArtist,
        OR: cursor && after ? [{ publishedAt: { lt: after } }, { publishedAt: after, publicId: { lt: cursor.id } }] : undefined,
      },
      orderBy: [{ publishedAt: 'desc' }, { publicId: 'desc' }],
      take: query.limit + 1,
    });
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const hasMore = rows.length > query.limit;
    return {
      data: page.map(profileView),
      pagination: {
        hasMore, nextCursor: hasMore && last?.publishedAt ? encodeCursor(binding, last.publishedAt.toISOString(), last.publicId) : null,
      },
    };
  }

  async queue(query: QueueQueryDto) {
    const cursor = query.cursor === undefined ? undefined : cursorDecode(query.cursor);
    const rows = await this.db.artistApplication.findMany({
      where: {
        status: 'pending', artistProfile: { user: activeUser },
        OR: cursor ? [{ submittedAt: { gt: cursor.submittedAt } },
          { submittedAt: cursor.submittedAt, publicId: { gt: cursor.publicId } }] : undefined,
      },
      orderBy: [{ submittedAt: 'asc' }, { publicId: 'asc' }], take: query.limit + 1,
      include: {
        artistProfile: { select: { user: { select: { publicId: true } } } },
        revisions: { orderBy: { number: 'desc' }, take: 1, select: { displayName: true } },
      },
    });
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      data: page.map((row) => ({ ...appSummary(row), applicantId: row.artistProfile.user.publicId, displayName: row.revisions[0]?.displayName })),
      pagination: { hasMore, nextCursor: hasMore && last ? cursorEncode(last) : null },
    };
  }

  async reviewDetail(actor: Actor, id: string) {
    const detail = await this.db.$transaction(async (tx) => {
      const reviewerId = await this.staff(tx, actor, STAFF_READ);
      const row = await tx.artistApplication.findUnique({
        where: { publicId: id },
        include: {
          artistProfile: { select: { user: { select: { publicId: true } } } },
          revisions: { orderBy: { number: 'desc' }, take: 1, select: revisionSelect },
          decisions: { orderBy: [{ decidedAt: 'asc' }, { publicId: 'asc' }], include: {
            reviewer: { select: { publicId: true } }, revision: { select: { number: true } },
          } },
        },
      });
      const revision = row?.revisions[0];
      if (!row || !revision) throw new NotFoundException();
      await tx.artistReviewRead.create({ data: { reviewerId, revisionId: revision.id, requestId: actor.requestId } });
      return { row, revision };
    });
    const { row, revision } = detail;
    const evidence = await Promise.all(revision.evidence.map(async ({ evidence }) => {
      if (!evidence.readyKey) throw new ApiProblem(503, 'TEMPORARILY_UNAVAILABLE', 'Private evidence is unavailable');
      return { id: evidence.publicId, url: await this.store.reviewUrl(evidence.readyKey) };
    }));
    return {
      ...appSummary(row), applicantId: row.artistProfile.user.publicId,
      submission: {
        revision: revision.number, displayName: revision.displayName, statement: revision.statement,
        submittedAt: revision.submittedAt.toISOString(), evidence,
      },
      decisions: row.decisions.map((decision) => ({
        id: decision.publicId, action: decision.action, reason: decision.reason,
        applicantMessage: decision.applicantMessage, reviewerId: decision.reviewer.publicId,
        revision: decision.revision.number, decidedAt: decision.decidedAt.toISOString(),
      })),
    };
  }

  decide(actor: Actor, id: string, action: ArtistReviewAction, version: number, key: string, input: ReviewDecisionDto) {
    if (action !== 'approve' && !input.applicantMessage) {
      throw new ApiProblem(422, 'VALIDATION_ERROR', 'An applicant-facing message is required');
    }
    const target: ArtistApplicationStatus = transitions[action];
    return this.db.$transaction(async (tx) => {
      const reviewerId = await this.staff(tx, actor, STAFF_DECIDE);
      return artistCommand(tx, reviewerId, 'artist-review:' + id + ':' + action, key,
        { version, reason: input.reason, applicantMessage: input.applicantMessage ?? null }, async () => {
          const row = await tx.artistApplication.findUnique({
            where: { publicId: id },
            include: {
              artistProfile: { select: { userId: true, verificationStatus: true, user: { select: { status: true, deletedAt: true } } } },
              revisions: { orderBy: { number: 'desc' }, take: 1, select: { id: true, displayName: true } },
            },
          });
          const revision = row?.revisions[0];
          if (!row || !revision) throw new NotFoundException();
          if (row.artistProfile.userId === reviewerId) throw new ForbiddenException();
          if (row.version !== version) versionConflict();
          if (row.status !== 'pending' || row.artistProfile.verificationStatus !== 'pending' ||
            row.artistProfile.user.status !== 'active' || row.artistProfile.user.deletedAt) transitionConflict();
          const now = new Date();
          const updated = await tx.artistApplication.updateMany({
            where: { id: row.id, version, status: 'pending' },
            data: { version: { increment: 1 }, status: target, closedAt: target === 'information_required' ? null : now },
          });
          if (!updated.count) versionConflict();
          if (target !== 'information_required') {
            const profile = await tx.artistProfile.updateMany({
              where: { id: row.artistProfileId, verificationStatus: 'pending',
                user: { ...activeUser } },
              data: { verificationStatus: target, displayName: revision.displayName,
                verifiedAt: target === 'approved' ? now : null, version: { increment: 1 } },
            });
            if (!profile.count) transitionConflict();
            if (target === 'approved') {
              const userId = row.artistProfile.userId;
              await tx.userCapability.upsert({
                where: { userId_capability: { userId, capability: 'artist' } },
                create: { userId, capability: 'artist' }, update: {},
              });
            }
          }
          const decision = await tx.artistReviewDecision.create({
            data: {
              publicId: publicId('ard'), applicationId: row.id, revisionId: revision.id, reviewerId, action,
              reason: input.reason, applicantMessage: input.applicantMessage ?? null, decidedAt: now, requestId: actor.requestId,
            },
          });
          return { id: row.publicId, status: target, version: version + 1,
            decision: { id: decision.publicId, action, decidedAt: now.toISOString() } };
        });
    });
  }
}
