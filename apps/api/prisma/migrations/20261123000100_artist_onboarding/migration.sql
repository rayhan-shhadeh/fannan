BEGIN;

-- CreateEnum
CREATE TYPE "ArtistVerification" AS ENUM ('not_applied', 'pending', 'approved', 'rejected', 'suspended');

-- CreateEnum
CREATE TYPE "ArtistApplicationStatus" AS ENUM ('pending', 'information_required', 'approved', 'rejected');

-- CreateEnum
CREATE TYPE "ArtistReviewAction" AS ENUM ('approve', 'reject', 'request_information');

-- CreateEnum
CREATE TYPE "ArtistEvidenceStatus" AS ENUM ('awaiting_upload', 'verifying', 'ready', 'rejected');

-- CreateTable
CREATE TABLE "artist_profiles" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(26) NOT NULL,
    "user_id" UUID NOT NULL,
    "display_name" VARCHAR(255) NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "public_bio" TEXT,
    "location" VARCHAR(255),
    "links" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "verification_status" "ArtistVerification" NOT NULL DEFAULT 'not_applied',
    "verified_at" TIMESTAMPTZ(3),
    "published_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "artist_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artist_applications" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(26) NOT NULL,
    "artist_profile_id" UUID NOT NULL,
    "status" "ArtistApplicationStatus" NOT NULL DEFAULT 'pending',
    "version" INTEGER NOT NULL DEFAULT 1,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closed_at" TIMESTAMPTZ(3),

    CONSTRAINT "artist_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artist_application_revisions" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "display_name" VARCHAR(255) NOT NULL,
    "statement" TEXT NOT NULL,
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artist_application_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artist_evidence" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(26) NOT NULL,
    "owner_id" UUID NOT NULL,
    "mime_type" VARCHAR(16) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "status" "ArtistEvidenceStatus" NOT NULL DEFAULT 'awaiting_upload',
    "claim_id" UUID,
    "claim_until" TIMESTAMPTZ(3),
    "ready_key" TEXT,
    "ready_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artist_evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artist_revision_evidence" (
    "revision_id" UUID NOT NULL,
    "evidence_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "artist_revision_evidence_pkey" PRIMARY KEY ("revision_id","evidence_id")
);

-- CreateTable
CREATE TABLE "artist_review_decisions" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(26) NOT NULL,
    "application_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "action" "ArtistReviewAction" NOT NULL,
    "reason" TEXT NOT NULL,
    "applicant_message" TEXT,
    "request_id" VARCHAR(64) NOT NULL,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artist_review_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artist_review_reads" (
    "id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "revision_id" UUID NOT NULL,
    "request_id" VARCHAR(64) NOT NULL,
    "viewed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artist_review_reads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artist_command_replays" (
    "actor_id" UUID NOT NULL,
    "operation" VARCHAR(100) NOT NULL,
    "key_digest" CHAR(64) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "response" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artist_command_replays_pkey" PRIMARY KEY ("actor_id","operation","key_digest")
);

-- CreateIndex
CREATE UNIQUE INDEX "artist_profiles_public_id_key" ON "artist_profiles"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "artist_profiles_user_id_key" ON "artist_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "artist_profiles_slug_key" ON "artist_profiles"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "artist_applications_public_id_key" ON "artist_applications"("public_id");

-- CreateIndex
CREATE INDEX "artist_applications_artist_profile_id_submitted_at_public_i_idx" ON "artist_applications"("artist_profile_id", "submitted_at", "public_id");

-- CreateIndex
CREATE INDEX "artist_applications_status_submitted_at_public_id_idx" ON "artist_applications"("status", "submitted_at", "public_id");

-- CreateIndex
CREATE UNIQUE INDEX "artist_application_revisions_application_id_number_key" ON "artist_application_revisions"("application_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "artist_evidence_public_id_key" ON "artist_evidence"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "artist_evidence_ready_key_key" ON "artist_evidence"("ready_key");

-- CreateIndex
CREATE INDEX "artist_evidence_owner_id_created_at_idx" ON "artist_evidence"("owner_id", "created_at");

-- CreateIndex
CREATE INDEX "artist_revision_evidence_evidence_id_idx" ON "artist_revision_evidence"("evidence_id");

-- CreateIndex
CREATE UNIQUE INDEX "artist_revision_evidence_revision_id_position_key" ON "artist_revision_evidence"("revision_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "artist_review_decisions_public_id_key" ON "artist_review_decisions"("public_id");

-- CreateIndex
CREATE INDEX "artist_review_decisions_reviewer_id_decided_at_idx" ON "artist_review_decisions"("reviewer_id", "decided_at");

-- CreateIndex
CREATE UNIQUE INDEX "artist_review_decisions_application_id_revision_id_key" ON "artist_review_decisions"("application_id", "revision_id");

-- CreateIndex
CREATE INDEX "artist_review_reads_revision_id_viewed_at_idx" ON "artist_review_reads"("revision_id", "viewed_at");

-- CreateIndex
CREATE INDEX "artist_command_replays_created_at_idx" ON "artist_command_replays"("created_at");

-- AddForeignKey
ALTER TABLE "artist_profiles" ADD CONSTRAINT "artist_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_applications" ADD CONSTRAINT "artist_applications_artist_profile_id_fkey" FOREIGN KEY ("artist_profile_id") REFERENCES "artist_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_application_revisions" ADD CONSTRAINT "artist_application_revisions_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "artist_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_evidence" ADD CONSTRAINT "artist_evidence_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_revision_evidence" ADD CONSTRAINT "artist_revision_evidence_revision_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "artist_application_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_revision_evidence" ADD CONSTRAINT "artist_revision_evidence_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "artist_evidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_review_decisions" ADD CONSTRAINT "artist_review_decisions_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "artist_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_review_decisions" ADD CONSTRAINT "artist_review_decisions_revision_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "artist_application_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_review_decisions" ADD CONSTRAINT "artist_review_decisions_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_review_reads" ADD CONSTRAINT "artist_review_reads_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_review_reads" ADD CONSTRAINT "artist_review_reads_revision_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "artist_application_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artist_command_replays" ADD CONSTRAINT "artist_command_replays_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX artist_applications_one_active
  ON artist_applications (artist_profile_id)
  WHERE status IN ('pending', 'information_required');

ALTER TABLE artist_profiles ADD CONSTRAINT artist_profiles_version_ck CHECK (version > 0);
ALTER TABLE artist_applications ADD CONSTRAINT artist_applications_version_ck CHECK (version > 0);
ALTER TABLE artist_applications ADD CONSTRAINT artist_applications_closed_ck
  CHECK ((status IN ('approved', 'rejected')) = (closed_at IS NOT NULL));
ALTER TABLE artist_application_revisions ADD CONSTRAINT artist_application_revisions_content_ck
  CHECK (number > 0 AND char_length(btrim(display_name)) > 0 AND char_length(btrim(statement)) BETWEEN 1 AND 1000);
ALTER TABLE artist_evidence ADD CONSTRAINT artist_evidence_upload_ck
  CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp') AND size_bytes BETWEEN 1 AND 10000000);
ALTER TABLE artist_evidence ADD CONSTRAINT artist_evidence_verification_ck
  CHECK ((status = 'verifying' AND claim_id IS NOT NULL AND claim_until IS NOT NULL
          OR status <> 'verifying' AND claim_id IS NULL AND claim_until IS NULL)
     AND (status = 'ready' AND ready_key IS NOT NULL AND ready_at IS NOT NULL
          OR status <> 'ready' AND ready_key IS NULL AND ready_at IS NULL));
ALTER TABLE artist_revision_evidence ADD CONSTRAINT artist_revision_evidence_position_ck
  CHECK (position BETWEEN 0 AND 4);
ALTER TABLE artist_review_decisions ADD CONSTRAINT artist_review_decisions_message_ck
  CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000
    AND (action = 'approve' OR applicant_message IS NOT NULL)
    AND (applicant_message IS NULL OR char_length(btrim(applicant_message)) BETWEEN 1 AND 1000));

CREATE FUNCTION reject_artist_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Artist review history is append-only' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER artist_review_decisions_immutable BEFORE UPDATE OR DELETE ON artist_review_decisions
  FOR EACH ROW EXECUTE FUNCTION reject_artist_history_mutation();
CREATE TRIGGER artist_application_revisions_immutable BEFORE UPDATE OR DELETE ON artist_application_revisions
  FOR EACH ROW EXECUTE FUNCTION reject_artist_history_mutation();
CREATE TRIGGER artist_revision_evidence_immutable BEFORE UPDATE OR DELETE ON artist_revision_evidence
  FOR EACH ROW EXECUTE FUNCTION reject_artist_history_mutation();
CREATE TRIGGER artist_review_reads_immutable BEFORE UPDATE OR DELETE ON artist_review_reads
  FOR EACH ROW EXECUTE FUNCTION reject_artist_history_mutation();

COMMIT;
