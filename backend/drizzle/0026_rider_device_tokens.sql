CREATE TABLE IF NOT EXISTS "rider_device_tokens" (
  "rider_id" uuid PRIMARY KEY NOT NULL REFERENCES "riders"("id") ON DELETE CASCADE,
  "token" varchar(512) NOT NULL,
  "platform" varchar(16) NOT NULL,
  "updated_at" timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rider_device_tokens" ENABLE ROW LEVEL SECURITY;
-- No public/anon policies: push tokens are read only by the authenticated backend.
