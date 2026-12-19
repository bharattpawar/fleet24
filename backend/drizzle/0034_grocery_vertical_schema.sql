-- Grocery vertical, step 1 (schema only). See docs/GROCERY_VERTICAL_ARCHITECTURE.md.
-- Safe on existing data: every new vertical column defaults to 'restaurant', so all current
-- restaurants, outlets, orders and carts are backfilled as food rows. No grocery behaviour yet.
DO $$ BEGIN
  CREATE TYPE "vertical" AS ENUM ('restaurant', 'grocery');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  CREATE TYPE "reimbursement_status" AS ENUM ('pending', 'paid');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
ALTER TABLE "restaurants" ADD COLUMN IF NOT EXISTS "vertical" "vertical" DEFAULT 'restaurant' NOT NULL;
--> statement-breakpoint
ALTER TABLE "restaurant_outlets" ADD COLUMN IF NOT EXISTS "vertical" "vertical" DEFAULT 'restaurant' NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "restaurant_outlets_vertical_idx" ON "restaurant_outlets" USING btree ("vertical");
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "vertical" "vertical" DEFAULT 'restaurant' NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "orders_vertical_created_at_idx" ON "orders" USING btree ("vertical", "created_at");
--> statement-breakpoint
-- One active order per customer PER VERTICAL (was: per customer). Same index name, so the
-- payments service's 23505 recovery keeps matching it.
DROP INDEX IF EXISTS "orders_single_active_per_customer_idx";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "orders_single_active_per_customer_idx" ON "orders" USING btree ("customer_id", "vertical") WHERE status IN ('placed', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery');
--> statement-breakpoint
ALTER TABLE "customer_carts" ADD COLUMN IF NOT EXISTS "vertical" "vertical" DEFAULT 'restaurant' NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "customer_carts_customer_vertical_idx" ON "customer_carts" USING btree ("customer_id", "vertical");
--> statement-breakpoint
DROP INDEX IF EXISTS "customer_carts_customer_id_idx";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "product_categories" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "parent_id" uuid REFERENCES "product_categories"("id") ON DELETE restrict,
  "name" varchar(100) NOT NULL,
  "slug" varchar(120) NOT NULL,
  "image_url" text,
  "sort_order" integer DEFAULT 0 NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "product_categories_not_own_parent" CHECK ("parent_id" IS NULL OR "parent_id" <> "id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "product_categories_slug_idx" ON "product_categories" USING btree ("slug");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "product_categories_parent_id_idx" ON "product_categories" USING btree ("parent_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "products" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "category_id" uuid NOT NULL REFERENCES "product_categories"("id") ON DELETE restrict,
  "name" varchar(150) NOT NULL,
  "brand" varchar(100),
  "description" text,
  "pack_size" numeric(10, 3) NOT NULL,
  "pack_unit" varchar(10) NOT NULL,
  "mrp" numeric(10, 2) NOT NULL,
  "selling_price" numeric(10, 2) NOT NULL,
  "gst_rate" numeric(5, 2) DEFAULT '0.00' NOT NULL,
  "barcode" varchar(32),
  "image_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "is_veg" boolean DEFAULT true NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "products_prices_valid" CHECK ("selling_price" >= 0 AND "selling_price" <= "mrp"),
  CONSTRAINT "products_pack_size_positive" CHECK ("pack_size" > 0),
  CONSTRAINT "products_gst_rate_range" CHECK ("gst_rate" >= 0 AND "gst_rate" <= 100)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "products_barcode_idx" ON "products" USING btree ("barcode");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "products_category_id_idx" ON "products" USING btree ("category_id");
--> statement-breakpoint
-- Known kirana shops (for live ETA and rider suggestions). Not app partners.
CREATE TABLE IF NOT EXISTS "kirana_shops" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" varchar(150) NOT NULL,
  "address" text NOT NULL,
  "latitude" numeric(10, 7) NOT NULL,
  "longitude" numeric(10, 7) NOT NULL,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "kirana_shops_location_range" CHECK ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kirana_shops_is_active_idx" ON "kirana_shops" USING btree ("is_active");
--> statement-breakpoint
-- One row per shop bill, so an order can have several (order_id is deliberately not unique).
CREATE TABLE IF NOT EXISTS "grocery_purchases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE restrict,
  "rider_id" uuid REFERENCES "riders"("id") ON DELETE set null,
  "kirana_shop_id" uuid REFERENCES "kirana_shops"("id") ON DELETE set null,
  "shop_name" varchar(150) NOT NULL,
  "shop_address" text,
  "shop_latitude" numeric(10, 7),
  "shop_longitude" numeric(10, 7),
  "bill_total" numeric(10, 2),
  "bill_photo_media_id" uuid REFERENCES "media_assets"("id") ON DELETE set null,
  "items_found" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "items_missing" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "payment_method" varchar(30) DEFAULT 'rider_upi' NOT NULL,
  "upi_reference" varchar(100),
  "reimbursement_status" "reimbursement_status" DEFAULT 'pending' NOT NULL,
  "reimbursed_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "grocery_purchases_bill_total_valid" CHECK ("bill_total" IS NULL OR "bill_total" >= 0),
  CONSTRAINT "grocery_purchases_shop_location_valid" CHECK (("shop_latitude" IS NULL AND "shop_longitude" IS NULL) OR ("shop_latitude" IS NOT NULL AND "shop_longitude" IS NOT NULL AND "shop_latitude" BETWEEN -90 AND 90 AND "shop_longitude" BETWEEN -180 AND 180))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "grocery_purchases_order_id_idx" ON "grocery_purchases" USING btree ("order_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "grocery_purchases_rider_id_idx" ON "grocery_purchases" USING btree ("rider_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "grocery_purchases_reimbursement_status_idx" ON "grocery_purchases" USING btree ("reimbursement_status");
--> statement-breakpoint
-- Order lines: menu_item_id was already nullable (SET NULL when a dish is deleted), so the rule
-- here is AT MOST one ref; the item_name/unit_price snapshot stays the source of truth.
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "product_id" uuid REFERENCES "products"("id") ON DELETE set null;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_items_product_id_idx" ON "order_items" USING btree ("product_id");
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "order_items" ADD CONSTRAINT "order_items_single_item_ref" CHECK (num_nonnulls("menu_item_id", "product_id") <= 1);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
-- Cart lines: exactly one of menu_item_id / product_id (both cascade on delete).
ALTER TABLE "cart_items" ALTER COLUMN "menu_item_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "cart_items" ADD COLUMN IF NOT EXISTS "product_id" uuid REFERENCES "products"("id") ON DELETE cascade;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "cart_items_cart_product_idx" ON "cart_items" USING btree ("cart_id", "product_id");
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_exactly_one_item_ref" CHECK (num_nonnulls("menu_item_id", "product_id") = 1);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
-- RLS on, no policies, like the other backend-only tables.
ALTER TABLE "product_categories" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "kirana_shops" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "grocery_purchases" ENABLE ROW LEVEL SECURITY;
