CREATE TABLE IF NOT EXISTS recipe_automation_settings (
  provider VARCHAR(50) PRIMARY KEY,
  scheduled_imports_enabled BOOLEAN,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by INTEGER REFERENCES admins(id) ON DELETE SET NULL
);
