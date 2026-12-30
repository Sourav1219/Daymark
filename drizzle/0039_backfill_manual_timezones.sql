-- Preserve existing preferences where the last write could have changed the timezone.
UPDATE "user_settings"
SET "timezone_set_manually_at" = "updated_at"
WHERE "timezone_set_manually_at" IS NULL
  AND (
    ("timezone_confirmed_at" IS NOT NULL AND "updated_at" > "timezone_confirmed_at")
    OR ("timezone_confirmed_at" IS NULL AND ("timezone" <> 'UTC' OR "version" > 1))
  );
