ALTER TABLE "categories" ADD COLUMN "paste_owner" TEXT;

-- Category edits and settings writes invalidate the original paste's ownership.
CREATE TRIGGER "invalidate_category_paste_owner"
AFTER UPDATE ON "categories"
WHEN OLD."paste_owner" IS NOT NULL AND NEW."paste_owner" = OLD."paste_owner"
  AND (NEW."id" IS NOT OLD."id"
    OR NEW."label" IS NOT OLD."label"
    OR NEW."icon" IS NOT OLD."icon"
    OR NEW."color_light" IS NOT OLD."color_light"
    OR NEW."color_dark" IS NOT OLD."color_dark"
    OR NEW."position" IS NOT OLD."position"
    OR NEW."is_essential" IS NOT OLD."is_essential")
BEGIN
    UPDATE "categories" SET "paste_owner" = NULL WHERE "id" = NEW."id";
END;
