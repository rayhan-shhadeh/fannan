CREATE TYPE "OrderStatus" AS ENUM ('pending_collection', 'fulfilling', 'shipped', 'delivered', 'cancelled');
CREATE TYPE "PaymentStatus" AS ENUM ('pending_collection', 'collected', 'refused', 'disputed');
CREATE TYPE "PaymentMethod" AS ENUM ('cash_on_delivery');
CREATE TYPE "ShippingZone" AS ENUM ('west_bank', 'jerusalem', 'lands_48');
CREATE TYPE "ShipmentStatus" AS ENUM ('pending', 'created', 'in_transit', 'delivered', 'exception', 'cancelled');

CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(26) NOT NULL,
    "buyer_id" UUID NOT NULL,
    "artist_profile_id" UUID NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'pending_collection',
    "subtotal" DECIMAL(15,2) NOT NULL,
    "shipping_amount" DECIMAL(15,2) NOT NULL,
    "total_amount" DECIMAL(15,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'ILS',
    "payment_method" "PaymentMethod" NOT NULL DEFAULT 'cash_on_delivery',
    "shipping_zone" "ShippingZone" NOT NULL,
    "recipient_name" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(32) NOT NULL,
    "city" VARCHAR(120) NOT NULL,
    "address_line1" VARCHAR(255) NOT NULL,
    "address_line2" VARCHAR(255),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3),
    CONSTRAINT "orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "orders_amounts_valid" CHECK ("currency" = 'ILS' AND "subtotal" > 0 AND "shipping_amount" >= 0 AND "total_amount" = "subtotal" + "shipping_amount" AND "total_amount" <= 999.00 AND "version" > 0),
    CONSTRAINT "orders_buyer_id_fkey" FOREIGN KEY ("buyer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "orders_artist_profile_id_fkey" FOREIGN KEY ("artist_profile_id") REFERENCES "artist_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "orders_public_id_key" ON "orders"("public_id");
CREATE INDEX "orders_buyer_created_idx" ON "orders"("buyer_id", "created_at", "public_id");
CREATE INDEX "orders_artist_created_idx" ON "orders"("artist_profile_id", "created_at", "public_id");

CREATE TABLE "order_items" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "artwork_id" UUID NOT NULL,
    "artist_profile_id" UUID NOT NULL,
    "title_snapshot" VARCHAR(255) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(15,2) NOT NULL,
    "total_price" DECIMAL(15,2) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "order_items_values_valid" CHECK ("quantity" > 0 AND "unit_price" > 0 AND "total_price" = "unit_price" * "quantity"),
    CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "order_items_artwork_id_fkey" FOREIGN KEY ("artwork_id") REFERENCES "artworks"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "order_items_artist_profile_id_fkey" FOREIGN KEY ("artist_profile_id") REFERENCES "artist_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");
CREATE INDEX "order_items_artwork_id_idx" ON "order_items"("artwork_id");

CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(26) NOT NULL,
    "order_id" UUID NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'pending_collection',
    "method" "PaymentMethod" NOT NULL DEFAULT 'cash_on_delivery',
    "amount" DECIMAL(15,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'ILS',
    "version" INTEGER NOT NULL DEFAULT 1,
    "collected_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payments_values_valid" CHECK ("amount" > 0 AND "currency" = 'ILS' AND "version" > 0),
    CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "payments_public_id_key" ON "payments"("public_id");
CREATE UNIQUE INDEX "payments_order_id_key" ON "payments"("order_id");
CREATE INDEX "payments_status_created_idx" ON "payments"("status", "created_at");

CREATE TABLE "shipments" (
    "id" UUID NOT NULL,
    "public_id" VARCHAR(26) NOT NULL,
    "order_id" UUID NOT NULL,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'pending',
    "zone" "ShippingZone" NOT NULL,
    "cost" DECIMAL(15,2) NOT NULL,
    "tracking_number" VARCHAR(120),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "shipments_cost_valid" CHECK ("cost" >= 0 AND "cost" <= 999.00),
    CONSTRAINT "shipments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "shipments_public_id_key" ON "shipments"("public_id");
CREATE UNIQUE INDEX "shipments_order_id_key" ON "shipments"("order_id");
CREATE INDEX "shipments_status_created_idx" ON "shipments"("status", "created_at");

CREATE TABLE "order_command_replays" (
    "actor_id" UUID NOT NULL,
    "operation" VARCHAR(64) NOT NULL,
    "key_digest" CHAR(64) NOT NULL,
    "fingerprint" CHAR(64) NOT NULL,
    "response" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "order_command_replays_pkey" PRIMARY KEY ("actor_id", "operation", "key_digest"),
    CONSTRAINT "order_command_replays_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
