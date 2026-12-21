-- Grocery shops are partners, exactly like restaurants: the same tables, marked by "vertical".
-- See docs/GROCERY_VERTICAL_ARCHITECTURE.md. Safe on existing data: every new vertical column
-- defaults to 'restaurant', so all current restaurants, outlets, orders and carts stay food.
DO $$ BEGIN
  CREATE TYPE "vertical" AS ENUM ('restaurant', 'grocery');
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
-- One active order per customer PER SECTION (was: per customer). Same index name, so the
-- payments service's 23505 recovery keeps matching it.
DROP INDEX IF EXISTS "orders_single_active_per_customer_idx";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "orders_single_active_per_customer_idx" ON "orders" USING btree ("customer_id", "vertical") WHERE status IN ('placed', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery');
--> statement-breakpoint
-- One cart per customer PER SECTION (was: per customer).
ALTER TABLE "customer_carts" ADD COLUMN IF NOT EXISTS "vertical" "vertical" DEFAULT 'restaurant' NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "customer_carts_customer_vertical_idx" ON "customer_carts" USING btree ("customer_id", "vertical");
--> statement-breakpoint
DROP INDEX IF EXISTS "customer_carts_customer_id_idx";
--> statement-breakpoint
-- Optional pack size shown next to an item name, such as "500 g".
ALTER TABLE "menu_items" ADD COLUMN IF NOT EXISTS "pack_size" varchar(30);
