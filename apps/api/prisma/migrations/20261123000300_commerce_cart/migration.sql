CREATE TABLE "carts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "carts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "carts_version_positive" CHECK ("version" > 0),
    CONSTRAINT "carts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "carts_user_id_key" ON "carts"("user_id");

CREATE TABLE "cart_items" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(26) NOT NULL,
    "cart_id" UUID NOT NULL,
    "artwork_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price_snapshot" DECIMAL(15,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "cart_items_quantity_range" CHECK ("quantity" >= 1 AND "quantity" <= 1000000),
    CONSTRAINT "cart_items_price_positive" CHECK ("unit_price_snapshot" > 0),
    CONSTRAINT "cart_items_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "cart_items_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "cart_items_public_id_key" ON "cart_items"("public_id");
CREATE UNIQUE INDEX "cart_items_cart_id_artwork_id_key" ON "cart_items"("cart_id", "artwork_id");
CREATE INDEX "cart_items_artwork_id_idx" ON "cart_items"("artwork_id");

CREATE TABLE "cart_command_replays" (
    "cart_id" UUID NOT NULL,
    "operation" VARCHAR(32) NOT NULL,
    "key_digest" CHAR(64) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "response" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "cart_command_replays_pkey" PRIMARY KEY ("cart_id", "operation", "key_digest"),
    CONSTRAINT "cart_command_replays_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
