ALTER TABLE "artworks" ALTER COLUMN "currency" SET DEFAULT 'ILS';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "artworks" WHERE "currency" <> 'ILS') THEN
    RAISE EXCEPTION 'Cannot switch artwork currency to ILS while non-ILS artwork prices exist. Migrate prices with an approved exchange-rate snapshot first.';
  END IF;
END $$;

ALTER TABLE "artworks" DROP CONSTRAINT "artwork_catalog_invariants";

ALTER TABLE "artworks" ADD CONSTRAINT "artwork_catalog_invariants" CHECK (
  char_length(btrim(title)) > 0 AND currency = 'ILS' AND (base_price IS NULL OR base_price > 0) AND version > 0
  AND ((status = 'published') = (published_at IS NOT NULL))
  AND ((status = 'pending_review') = (submitted_at IS NOT NULL))
  AND (status NOT IN ('published', 'pending_review') OR (
    base_price IS NOT NULL AND medium IS NOT NULL AND description IS NOT NULL
    AND (type = 'digital' OR (width_mm IS NOT NULL AND height_mm IS NOT NULL))
  ))
);
