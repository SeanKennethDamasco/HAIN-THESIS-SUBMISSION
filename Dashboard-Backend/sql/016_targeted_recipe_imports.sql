CREATE TABLE IF NOT EXISTS recipe_import_target_state (
  provider VARCHAR(50) NOT NULL,
  target VARCHAR(50) NOT NULL,
  cursor_offset INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (provider, target),
  CHECK (cursor_offset >= 0)
);

CREATE TABLE IF NOT EXISTS recipe_import_rotation_state (
  provider VARCHAR(50) PRIMARY KEY,
  next_target_index INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (next_target_index >= 0)
);

ALTER TABLE recipe_import_runs ADD COLUMN IF NOT EXISTS import_target VARCHAR(50);
