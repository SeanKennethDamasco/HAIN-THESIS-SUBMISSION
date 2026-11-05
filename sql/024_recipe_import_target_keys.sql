-- 024: allow namespaced recipe import targets alongside the four legacy keys.
--
-- Before: CHECK (target IN ('breakfast','vegetarian','vegan','filipino')), created
-- by 018 under the name recipe_import_target_configuration_target_check (verified
-- on the production database by a read-only inspection on 2026-10-26).
-- After: the four legacy keys stay valid, and namespaced keys such as
-- 'category:Seafood', 'area:Filipino', or (later) 'ingredient:chicken' are allowed.
-- The pattern matches parseTargetKey() in src/services/recipeProvider.ts:
-- a value of 1-40 characters, no ':' and no leading or trailing whitespace.
--
-- No rows are added, changed, or removed. Run through
-- `npm run migrate:recipe-import-target-keys` (one transaction) and only after
-- `src/scripts/precheckRecipeImportTargetKeys.ts --confirm-read-only` reports "unapplied".
-- Rollback: sql/024_recipe_import_target_keys_rollback.sql.

ALTER TABLE recipe_import_target_configuration
  DROP CONSTRAINT IF EXISTS recipe_import_target_configuration_target_check;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'recipe_import_target_configuration_target_key_format'
       AND conrelid = 'recipe_import_target_configuration'::regclass
  ) THEN
    ALTER TABLE recipe_import_target_configuration
      ADD CONSTRAINT recipe_import_target_configuration_target_key_format
      CHECK (target ~ '^(breakfast|vegetarian|vegan|filipino|(category|area|ingredient):[^:[:space:]]([^:]{0,38}[^:[:space:]])?)$');
  END IF;
END $$;
