CREATE TABLE IF NOT EXISTS recipe_import_sources (
  import_source_id BIGSERIAL PRIMARY KEY,
  provider VARCHAR(50) NOT NULL,
  external_recipe_id VARCHAR(100) NOT NULL,
  recipe_id UUID NOT NULL REFERENCES recipes(recipe_id) ON DELETE CASCADE,
  source_url TEXT,
  external_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, external_recipe_id)
);
CREATE INDEX IF NOT EXISTS idx_recipe_import_sources_recipe_id ON recipe_import_sources(recipe_id);

CREATE TABLE IF NOT EXISTS recipe_import_runs (
  import_run_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider VARCHAR(50) NOT NULL,
  trigger_type VARCHAR(30) NOT NULL,
  requested_batch_size INTEGER NOT NULL,
  fetched_count INTEGER NOT NULL DEFAULT 0,
  imported_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  duplicate_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'running',
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS recipe_import_events (
  import_event_id BIGSERIAL PRIMARY KEY,
  import_run_id UUID NOT NULL REFERENCES recipe_import_runs(import_run_id) ON DELETE CASCADE,
  provider VARCHAR(50) NOT NULL,
  external_recipe_id VARCHAR(100),
  recipe_id UUID REFERENCES recipes(recipe_id) ON DELETE SET NULL,
  outcome VARCHAR(20) NOT NULL,
  reason TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_recipe_import_events_run_created ON recipe_import_events(import_run_id, created_at);

CREATE TABLE IF NOT EXISTS recipe_import_state (
  provider VARCHAR(50) PRIMARY KEY,
  cursor_letter CHAR(1) NOT NULL DEFAULT 'a',
  cursor_offset INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
