-- Messages admins send to phones, and customers who switched offers off.
-- Additive only. MUST be applied before the backend that reads these tables is deployed.
CREATE TABLE IF NOT EXISTS "admin_notifications" (
  "id" uuid PRIMARY KEY NOT NULL,
  "audience" varchar(16) NOT NULL,
  "kind" varchar(16) NOT NULL,
  "target_user_id" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "to_one_person" boolean DEFAULT false NOT NULL,
  "title" varchar(65) NOT NULL,
  "body" text NOT NULL,
  "link" varchar(16) DEFAULT 'home' NOT NULL,
  "link_outlet_id" uuid REFERENCES "restaurant_outlets"("id") ON DELETE SET NULL,
  "devices" integer NOT NULL,
  "sent" integer DEFAULT 0 NOT NULL,
  "failed" integer DEFAULT 0 NOT NULL,
  "created_by" uuid REFERENCES "users"("id") ON DELETE SET NULL,
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "finished_at" timestamptz
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "admin_notifications_created_at_idx" ON "admin_notifications" ("created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notification_opt_outs" (
  "user_id" uuid PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "admin_notifications" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "notification_opt_outs" ENABLE ROW LEVEL SECURITY;
-- No public/anon policies: read and written only by the authenticated backend.
