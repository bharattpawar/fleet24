-- Bill photos hold a rider's payment details, so they never go in media_assets, which is served
-- publicly by id. They live here and are only served by an authenticated route.
CREATE TABLE IF NOT EXISTS "grocery_bill_photos" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE restrict,
  "rider_id" uuid REFERENCES "riders"("id") ON DELETE set null,
  "sha256" varchar(64) NOT NULL,
  "mime_type" varchar(20) NOT NULL,
  "width" integer NOT NULL,
  "height" integer NOT NULL,
  "size_bytes" integer NOT NULL,
  "data" bytea NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- A retried upload returns the same photo.
CREATE UNIQUE INDEX IF NOT EXISTS "grocery_bill_photos_order_rider_sha_idx" ON "grocery_bill_photos" USING btree ("order_id", "rider_id", "sha256");
--> statement-breakpoint
ALTER TABLE "grocery_bill_photos" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- No code ever wrote this column (0034 only created it).
ALTER TABLE "grocery_purchases" DROP COLUMN IF EXISTS "bill_photo_media_id";
--> statement-breakpoint
ALTER TABLE "grocery_purchases" ADD COLUMN IF NOT EXISTS "bill_photo_id" uuid REFERENCES "grocery_bill_photos"("id") ON DELETE restrict;
--> statement-breakpoint
-- One bill is claimed once.
CREATE UNIQUE INDEX IF NOT EXISTS "grocery_purchases_bill_photo_id_idx" ON "grocery_purchases" USING btree ("bill_photo_id");
