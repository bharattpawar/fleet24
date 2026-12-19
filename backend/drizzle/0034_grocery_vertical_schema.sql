-- Grocery vertical, step 1 (schema only). See docs/GROCERY_VERTICAL_ARCHITECTURE.md.
-- Safe on existing data: every new vertical column defaults to 'restaurant', so all current
-- restaurants, outlets, orders and carts are backfilled as food rows. No grocery behaviour yet.
DO $$ BEGIN
  CREATE TYPE "vertical" AS ENUM ('restaurant', 'grocery');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
DO $$ BEGIN
  CREATE TYPE "inventory_movement_type" AS ENUM ('restock', 'sale', 'reserve', 'release', 'damage', 'adjustment');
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
CREATE TABLE IF NOT EXISTS "store_inventory" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "outlet_id" uuid NOT NULL REFERENCES "restaurant_outlets"("id") ON DELETE cascade,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE cascade,
  "on_hand" integer DEFAULT 0 NOT NULL,
  "reserved" integer DEFAULT 0 NOT NULL,
  "low_stock_threshold" integer DEFAULT 5 NOT NULL,
  "price_override" numeric(10, 2),
  "is_listed" boolean DEFAULT true NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "store_inventory_stock_valid" CHECK ("on_hand" >= 0 AND "reserved" >= 0 AND "reserved" <= "on_hand"),
  CONSTRAINT "store_inventory_price_override_valid" CHECK ("price_override" IS NULL OR "price_override" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "store_inventory_outlet_product_idx" ON "store_inventory" USING btree ("outlet_id", "product_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "store_inventory_product_id_idx" ON "store_inventory" USING btree ("product_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "inventory_movements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "outlet_id" uuid NOT NULL REFERENCES "restaurant_outlets"("id") ON DELETE restrict,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE restrict,
  "type" "inventory_movement_type" NOT NULL,
  "quantity" integer NOT NULL,
  "actor_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "reason" text,
  "order_id" uuid REFERENCES "orders"("id") ON DELETE set null,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "inventory_movements_quantity_nonzero" CHECK ("quantity" <> 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inventory_movements_outlet_product_idx" ON "inventory_movements" USING btree ("outlet_id", "product_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "inventory_movements_order_id_idx" ON "inventory_movements" USING btree ("order_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "picklists" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE cascade,
  "picker_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "started_at" timestamptz,
  "finished_at" timestamptz,
  "missing_items" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "picklists_order_id_idx" ON "picklists" USING btree ("order_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "picklists_picker_user_id_idx" ON "picklists" USING btree ("picker_user_id");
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
ALTER TABLE "store_inventory" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "inventory_movements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "picklists" ENABLE ROW LEVEL SECURITY;
