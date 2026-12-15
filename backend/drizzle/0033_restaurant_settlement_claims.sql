-- Settlement claims. NOT YET APPLIED to any shared database. Additive only.
-- An order can be part of at most one live settlement (PRIMARY KEY on order_id); a refund is
-- deducted from restaurant payables only through claims, whose sum can never exceed the refund.
-- Rows are removed when a settlement fails, which releases its orders and refunds for the next one.
CREATE TABLE IF NOT EXISTS "restaurant_settlement_orders" (
  "order_id" uuid PRIMARY KEY REFERENCES "orders"("id") ON DELETE RESTRICT,
  "settlement_id" uuid NOT NULL REFERENCES "restaurant_settlements"("id") ON DELETE CASCADE,
  "item_total" numeric(12, 2) NOT NULL,
  "commission_amount" numeric(12, 2) NOT NULL DEFAULT 0,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "restaurant_settlement_orders_settlement_idx" ON "restaurant_settlement_orders" ("settlement_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "restaurant_settlement_refund_claims" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "settlement_id" uuid NOT NULL REFERENCES "restaurant_settlements"("id") ON DELETE CASCADE,
  "refund_id" uuid NOT NULL REFERENCES "refunds"("id") ON DELETE RESTRICT,
  "order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE RESTRICT,
  "amount" numeric(12, 2) NOT NULL CHECK ("amount" > 0),
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "restaurant_settlement_refund_claims_refund_idx" ON "restaurant_settlement_refund_claims" ("refund_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "restaurant_settlement_refund_claims_order_idx" ON "restaurant_settlement_refund_claims" ("order_id");
--> statement-breakpoint
ALTER TABLE "restaurant_settlement_orders" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "restaurant_settlement_refund_claims" ENABLE ROW LEVEL SECURITY;
-- No public/anon policies: read and written only by the authenticated backend.
