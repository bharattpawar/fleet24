-- Idempotency records for cart adds (and guest-cart transfers). NOT YET APPLIED to any shared database.
-- A row is written in the same transaction as the cart change it describes, so it exists if and only
-- if that change was committed. MUST be applied before the backend that reads it is deployed.
CREATE TABLE IF NOT EXISTS "cart_mutations" (
  "customer_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "mutation_id" uuid NOT NULL,
  "request_hash" varchar(64) NOT NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "cart_mutations_pkey" PRIMARY KEY ("customer_id", "mutation_id")
);
--> statement-breakpoint
ALTER TABLE "cart_mutations" ENABLE ROW LEVEL SECURITY;
-- No public/anon policies: read and written only by the authenticated backend.
