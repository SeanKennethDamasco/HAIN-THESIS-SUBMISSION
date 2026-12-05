-- Explicitly distinguish recipes with unreviewed allergen data from recipes
-- whose allergen declarations have been verified. This migration is safe to
-- run once per environment and does not infer or rewrite allergen arrays.
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS allergen_status VARCHAR(20);

-- Existing rows are unverified until an approved review process marks them.
UPDATE recipes
   SET allergen_status = 'unknown'
 WHERE allergen_status IS NULL;

ALTER TABLE recipes ALTER COLUMN allergen_status SET DEFAULT 'unknown';
ALTER TABLE recipes ALTER COLUMN allergen_status SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conname = 'recipes_allergen_status_check'
       AND conrelid = 'recipes'::regclass
  ) THEN
    ALTER TABLE recipes
      ADD CONSTRAINT recipes_allergen_status_check
      CHECK (allergen_status IN ('unknown', 'reviewed'));
  END IF;
END $$;
