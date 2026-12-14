-- One default delivery address per customer.
-- NOT YET APPLIED. Review, then run it with the normal release migration command.
--
-- Step 1 repairs any customer that already has several defaults (possible because default changes
-- used to be unset-then-write without a lock): the most recently updated one stays the default and
-- ties are broken by created_at, then id. A read-only check of the shared testing database found 0
-- affected customers, but other environments may differ, so this runs before the index is created.
UPDATE "customer_addresses" AS a
SET "is_default" = false
WHERE a."is_default"
  AND EXISTS (
    SELECT 1
    FROM "customer_addresses" AS b
    WHERE b."user_id" = a."user_id"
      AND b."is_default"
      AND (b."updated_at", b."created_at", b."id") > (a."updated_at", a."created_at", a."id")
  );
--> statement-breakpoint
-- Step 2: the database now refuses a second default for the same customer, so no race can create one.
CREATE UNIQUE INDEX IF NOT EXISTS "customer_addresses_one_default_idx"
  ON "customer_addresses" ("user_id")
  WHERE "is_default";
