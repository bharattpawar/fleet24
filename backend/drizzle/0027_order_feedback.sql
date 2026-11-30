CREATE TABLE IF NOT EXISTS "order_feedback" (
  "order_id" uuid PRIMARY KEY NOT NULL REFERENCES "orders"("id") ON DELETE CASCADE,
  "customer_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "outlet_id" uuid NOT NULL REFERENCES "restaurant_outlets"("id") ON DELETE CASCADE,
  "rider_id" uuid REFERENCES "riders"("id") ON DELETE SET NULL,
  "food_rating" smallint NOT NULL,
  "delivery_rating" smallint,
  "comment" varchar(1000),
  "issue_type" varchar(40),
  "issue_status" varchar(20),
  "resolution_note" varchar(1000),
  "resolved_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "resolved_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "order_feedback_food_rating_range" CHECK ("food_rating" BETWEEN 1 AND 5),
  CONSTRAINT "order_feedback_delivery_rating_range" CHECK ("delivery_rating" IS NULL OR "delivery_rating" BETWEEN 1 AND 5),
  CONSTRAINT "order_feedback_issue_status_valid" CHECK (
    ("issue_type" IS NULL AND "issue_status" IS NULL) OR
    ("issue_type" IS NOT NULL AND "issue_status" IN ('open', 'resolved'))
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_feedback_outlet_idx" ON "order_feedback" ("outlet_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_feedback_rider_idx" ON "order_feedback" ("rider_id", "created_at" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "order_feedback_open_issues_idx" ON "order_feedback" ("created_at" DESC) WHERE "issue_status" = 'open';
--> statement-breakpoint
ALTER TABLE "order_feedback" ENABLE ROW LEVEL SECURITY;
-- No public/anon policies: feedback is read and written only through the authenticated backend.
