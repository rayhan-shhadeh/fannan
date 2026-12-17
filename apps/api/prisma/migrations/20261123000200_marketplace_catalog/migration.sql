BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateEnum
CREATE TYPE "PrivateImagePurpose" AS ENUM ('application', 'artwork');

-- CreateEnum
CREATE TYPE "ArtworkType" AS ENUM ('physical', 'digital');

-- CreateEnum
CREATE TYPE "ArtworkSupply" AS ENUM ('unique', 'quantity');

-- CreateEnum
CREATE TYPE "ArtworkStatus" AS ENUM ('draft', 'pending_review', 'published', 'hidden', 'suspended', 'archived');

-- CreateEnum
CREATE TYPE "CatalogLocale" AS ENUM ('ar', 'en');

-- CreateEnum
CREATE TYPE "ArtworkReviewAction" AS ENUM ('approve', 'reject', 'request_revision');

-- AlterTable
ALTER TABLE "artist_evidence" ADD COLUMN     "purpose" "PrivateImagePurpose" NOT NULL DEFAULT 'application';
ALTER TABLE "artist_evidence" ADD COLUMN "source_sha256" CHAR(64);

-- CreateTable
CREATE TABLE "artworks" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(26) NOT NULL,
    "artist_profile_id" UUID NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT,
    "medium" VARCHAR(120),
    "materials" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "year" INTEGER,
    "edition" VARCHAR(120),
    "source_locale" "CatalogLocale" NOT NULL,
    "type" "ArtworkType" NOT NULL,
    "supply_type" "ArtworkSupply" NOT NULL,
    "base_price" DECIMAL(15,2),
    "currency" CHAR(3) NOT NULL DEFAULT 'USD',
    "width_mm" INTEGER,
    "height_mm" INTEGER,
    "depth_mm" INTEGER,
    "status" "ArtworkStatus" NOT NULL DEFAULT 'draft',
    "version" INTEGER NOT NULL DEFAULT 1,
    "published_at" TIMESTAMPTZ(3),
    "submitted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "artworks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory" (
    "artwork_id" UUID NOT NULL,
    "quantity_total" INTEGER NOT NULL,
    "quantity_available" INTEGER NOT NULL,

    CONSTRAINT "inventory_pkey" PRIMARY KEY ("artwork_id")
);

-- CreateTable
CREATE TABLE "artwork_translations" (
    "artwork_id" UUID NOT NULL,
    "locale" "CatalogLocale" NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "artwork_translations_pkey" PRIMARY KEY ("artwork_id","locale")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(64) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "parent_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "display_order" INTEGER NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_translations" (
    "category_id" UUID NOT NULL,
    "locale" "CatalogLocale" NOT NULL,
    "name" VARCHAR(150) NOT NULL,

    CONSTRAINT "category_translations_pkey" PRIMARY KEY ("category_id","locale")
);

-- CreateTable
CREATE TABLE "tags" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "label" VARCHAR(100) NOT NULL,

    CONSTRAINT "tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artwork_categories" (
    "artwork_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,

    CONSTRAINT "artwork_categories_pkey" PRIMARY KEY ("artwork_id","category_id")
);

-- CreateTable
CREATE TABLE "artwork_tags" (
    "artwork_id" UUID NOT NULL,
    "tag_id" UUID NOT NULL,

    CONSTRAINT "artwork_tags_pkey" PRIMARY KEY ("artwork_id","tag_id")
);

-- CreateTable
CREATE TABLE "artwork_media" (
    "artwork_id" UUID NOT NULL,
    "image_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "alt" VARCHAR(255) NOT NULL,

    CONSTRAINT "artwork_media_pkey" PRIMARY KEY ("artwork_id","image_id")
);

-- CreateTable
CREATE TABLE "artwork_moderation" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(26) NOT NULL,
    "artwork_id" UUID NOT NULL,
    "reviewed_version" INTEGER NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "action" "ArtworkReviewAction" NOT NULL,
    "reason" TEXT NOT NULL,
    "request_id" VARCHAR(64) NOT NULL,
    "decided_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artwork_moderation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artwork_search_documents" (
    "artwork_id" UUID NOT NULL,
    "locale" "CatalogLocale" NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,

    CONSTRAINT "artwork_search_documents_pkey" PRIMARY KEY ("artwork_id","locale")
);

-- CreateIndex
CREATE UNIQUE INDEX "artworks_public_id_key" ON "artworks"("public_id");

-- CreateIndex
CREATE INDEX "artworks_artist_profile_id_created_at_public_id_idx" ON "artworks"("artist_profile_id", "created_at", "public_id");

-- CreateIndex
CREATE INDEX "artworks_status_published_at_public_id_idx" ON "artworks"("status", "published_at", "public_id");

-- CreateIndex
CREATE INDEX "artworks_status_base_price_public_id_idx" ON "artworks"("status", "base_price", "public_id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_public_id_key" ON "categories"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE INDEX "categories_parent_id_active_display_order_public_id_idx" ON "categories"("parent_id", "active", "display_order", "public_id");

-- CreateIndex
CREATE UNIQUE INDEX "tags_slug_key" ON "tags"("slug");

-- CreateIndex
CREATE INDEX "artwork_categories_category_id_artwork_id_idx" ON "artwork_categories"("category_id", "artwork_id");

-- CreateIndex
CREATE INDEX "artwork_tags_tag_id_artwork_id_idx" ON "artwork_tags"("tag_id", "artwork_id");

-- CreateIndex
CREATE INDEX "artwork_media_image_id_idx" ON "artwork_media"("image_id");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_media_artwork_id_position_key" ON "artwork_media"("artwork_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_moderation_public_id_key" ON "artwork_moderation"("public_id");

-- CreateIndex
CREATE UNIQUE INDEX "artwork_moderation_artwork_id_reviewed_version_key" ON "artwork_moderation"("artwork_id", "reviewed_version");

-- AddForeignKey
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_artist_profile_id_fkey" FOREIGN KEY ("artist_profile_id") REFERENCES "artist_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_translations" ADD CONSTRAINT "artwork_translations_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_translations" ADD CONSTRAINT "category_translations_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_categories" ADD CONSTRAINT "artwork_categories_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_categories" ADD CONSTRAINT "artwork_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_tags" ADD CONSTRAINT "artwork_tags_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_tags" ADD CONSTRAINT "artwork_tags_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tags"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_media" ADD CONSTRAINT "artwork_media_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_media" ADD CONSTRAINT "artwork_media_image_id_fkey" FOREIGN KEY ("image_id") REFERENCES "artist_evidence"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_moderation" ADD CONSTRAINT "artwork_moderation_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_moderation" ADD CONSTRAINT "artwork_moderation_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artwork_search_documents" ADD CONSTRAINT "artwork_search_documents_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE artworks ADD CONSTRAINT artwork_catalog_invariants CHECK (
  char_length(btrim(title)) > 0 AND currency = 'USD' AND (base_price IS NULL OR base_price > 0) AND version > 0
  AND ((status = 'published') = (published_at IS NOT NULL))
  AND ((status = 'pending_review') = (submitted_at IS NOT NULL))
  AND (status NOT IN ('published', 'pending_review') OR (
    base_price IS NOT NULL AND medium IS NOT NULL AND description IS NOT NULL
    AND (type = 'digital' OR (width_mm IS NOT NULL AND height_mm IS NOT NULL))
  ))
);
ALTER TABLE inventory ADD CONSTRAINT inventory_bounds CHECK (
  quantity_total BETWEEN 1 AND 1000000 AND quantity_available BETWEEN 0 AND quantity_total
);
ALTER TABLE artwork_media ADD CONSTRAINT artwork_media_alt_ck CHECK (
  position BETWEEN 0 AND 7 AND char_length(btrim(alt)) > 0
);
ALTER TABLE categories ADD CONSTRAINT categories_parent_not_self CHECK (parent_id IS NULL OR parent_id <> id);
ALTER TABLE artist_evidence ADD CONSTRAINT private_image_purpose_ck CHECK (
  (purpose = 'application' AND left(public_id, 4) = 'ape_'
    AND (ready_key IS NULL OR ready_key LIKE 'artist-application/ready/%'))
  OR (purpose = 'artwork' AND left(public_id, 4) = 'ami_'
    AND source_sha256 IS NOT NULL AND source_sha256 ~ '^[0-9a-f]{64}$'
    AND (ready_key IS NULL OR ready_key LIKE 'artwork-preview/ready/%'))
);

CREATE FUNCTION fannan_inventory_supply_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE supply "ArtworkSupply";
BEGIN
  SELECT supply_type INTO supply FROM artworks WHERE id = NEW.artwork_id FOR UPDATE;
  IF supply = 'unique' AND NEW.quantity_total <> 1 THEN
    RAISE EXCEPTION 'Unique artworks require one inventory unit' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_respects_supply BEFORE INSERT OR UPDATE ON inventory
  FOR EACH ROW EXECUTE FUNCTION fannan_inventory_supply_check();

CREATE FUNCTION fannan_catalog_protect_supply() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.supply_type IS DISTINCT FROM OLD.supply_type THEN
    RAISE EXCEPTION 'Artwork supply type is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER artwork_supply_immutable BEFORE UPDATE OF supply_type ON artworks
  FOR EACH ROW EXECUTE FUNCTION fannan_catalog_protect_supply();

CREATE FUNCTION fannan_catalog_image_access_check() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM artist_evidence i
    JOIN artworks a ON a.id = NEW.artwork_id
    JOIN artist_profiles p ON p.id = a.artist_profile_id
    WHERE i.id = NEW.image_id AND i.owner_id = p.user_id AND i.purpose = 'artwork'
      AND i.status = 'ready' AND i.ready_key IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Artwork image must be ready and owned by its artist' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER artwork_media_private_scope BEFORE INSERT OR UPDATE ON artwork_media
  FOR EACH ROW EXECUTE FUNCTION fannan_catalog_image_access_check();
CREATE TRIGGER artwork_review_immutable BEFORE UPDATE OR DELETE ON artwork_moderation
  FOR EACH ROW EXECUTE FUNCTION reject_artist_history_mutation();

CREATE FUNCTION fannan_catalog_text(input text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT trim(regexp_replace(
    translate(regexp_replace(lower(normalize(input, NFKC)), U&'[\0610-\061a\0640\064b-\065f\0670]', '', 'g'),
      'أإآٱىؤئ', 'اااايوي'),
    '[[:space:]]+', ' ', 'g'));
$$;
CREATE INDEX artwork_search_documents_fts
  ON artwork_search_documents USING GIN (to_tsvector('simple', text));
CREATE INDEX artwork_search_documents_trigram
  ON artwork_search_documents USING GIN (text gin_trgm_ops);
CREATE INDEX artist_public_name_trigram
  ON artist_profiles USING GIN (fannan_catalog_text(display_name) gin_trgm_ops)
  WHERE verification_status = 'approved' AND published_at IS NOT NULL;
CREATE INDEX artist_public_text_fts
  ON artist_profiles USING GIN (
    to_tsvector('simple', fannan_catalog_text(display_name) || ' ' || fannan_catalog_text(coalesce(public_bio, '')))
  ) WHERE verification_status = 'approved' AND published_at IS NOT NULL;

INSERT INTO categories (id, public_id, name, slug, display_order)
VALUES
  (gen_random_uuid(), 'cat_traditional-crafts', 'Traditional Crafts', 'traditional-crafts', 1),
  (gen_random_uuid(), 'cat_modern-art', 'Modern Art', 'modern-art', 2),
  (gen_random_uuid(), 'cat_digital-art', 'Digital Art', 'digital-art', 3),
  (gen_random_uuid(), 'cat_photography', 'Photography', 'photography', 4),
  (gen_random_uuid(), 'cat_textile-design', 'Textile Design', 'textile-design', 5);

INSERT INTO category_translations (category_id, locale, name)
SELECT c.id, 'ar', ar.name FROM categories c JOIN (VALUES
  ('traditional-crafts', 'الحرف التقليدية'), ('modern-art', 'الفن الحديث'),
  ('digital-art', 'الفن الرقمي'), ('photography', 'التصوير الفوتوغرافي'), ('textile-design', 'تصميم النسيج')
) AS ar(slug, name) USING (slug);

INSERT INTO tags (id, slug, label)
VALUES
  (gen_random_uuid(), 'original', 'original'), (gen_random_uuid(), 'handmade', 'handmade'),
  (gen_random_uuid(), 'limited-edition', 'limited-edition'), (gen_random_uuid(), 'palestinian-theme', 'palestinian-theme'),
  (gen_random_uuid(), 'digital-print', 'digital-print'), (gen_random_uuid(), 'collectible', 'collectible');

COMMIT;
