-- Phase 2A: persistent targeting controls. NULL batch overrides preserve the
-- existing environment-controlled batch size until an administrator saves one.
ALTER TABLE recipe_automation_settings
  ADD COLUMN IF NOT EXISTS default_import_batch_size SMALLINT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'recipe_automation_settings_default_import_batch_size_check'
       AND conrelid = 'recipe_automation_settings'::regclass
  ) THEN
    ALTER TABLE recipe_automation_settings
      ADD CONSTRAINT recipe_automation_settings_default_import_batch_size_check
      CHECK (default_import_batch_size IS NULL OR default_import_batch_size BETWEEN 1 AND 25);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS recipe_import_target_configuration (
  provider VARCHAR(50) NOT NULL,
  target VARCHAR(50) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  priority SMALLINT NOT NULL,
  batch_size SMALLINT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  PRIMARY KEY (provider, target),
  CHECK (target IN ('breakfast', 'vegetarian', 'vegan', 'filipino')),
  CHECK (priority BETWEEN 1 AND 100),
  CHECK (batch_size IS NULL OR batch_size BETWEEN 1 AND 25)
);

-- This is the pre-Phase-2A order and leaves batch-size behavior unchanged.
INSERT INTO recipe_import_target_configuration (provider, target, enabled, priority, batch_size)
VALUES
  ('themealdb', 'breakfast', TRUE, 10, NULL),
  ('themealdb', 'vegetarian', TRUE, 20, NULL),
  ('themealdb', 'vegan', TRUE, 30, NULL),
  ('themealdb', 'filipino', TRUE, 40, NULL)
ON CONFLICT (provider, target) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_recipe_import_target_configuration_rotation
  ON recipe_import_target_configuration (provider, enabled, priority, target);
