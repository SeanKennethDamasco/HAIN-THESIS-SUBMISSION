-- Rollback for 024. Restores the original four-target allowlist.
--
-- Re-adding the old CHECK validates every existing row, so this statement fails
-- (and changes nothing) while any namespaced target row still exists. Disable and
-- delete those configuration rows deliberately first; this file never removes data.

ALTER TABLE recipe_import_target_configuration
  DROP CONSTRAINT IF EXISTS recipe_import_target_configuration_target_key_format;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'recipe_import_target_configuration_target_check'
       AND conrelid = 'recipe_import_target_configuration'::regclass
  ) THEN
    ALTER TABLE recipe_import_target_configuration
      ADD CONSTRAINT recipe_import_target_configuration_target_check
      CHECK (target IN ('breakfast', 'vegetarian', 'vegan', 'filipino'));
  END IF;
END $$;
