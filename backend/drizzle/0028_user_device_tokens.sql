CREATE TABLE IF NOT EXISTS "user_device_tokens" (
  "token" varchar(512) PRIMARY KEY NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "app_role" varchar(32) NOT NULL,
  "platform" varchar(16) NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  CONSTRAINT "user_device_tokens_app_role_valid" CHECK ("app_role" IN ('customer', 'restaurant_staff'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_device_tokens_user_role_idx" ON "user_device_tokens" ("user_id", "app_role");
--> statement-breakpoint
ALTER TABLE "user_device_tokens" ENABLE ROW LEVEL SECURITY;
-- No public/anon policies: push tokens are read and written only through the authenticated backend.
