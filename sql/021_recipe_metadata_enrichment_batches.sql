CREATE TABLE IF NOT EXISTS recipe_metadata_enrichment_runs (
  run_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'queued',
  max_recipes SMALLINT NOT NULL,
  batch_size SMALLINT NOT NULL DEFAULT 10,
  scanned_count INTEGER NOT NULL DEFAULT 0,
  suggested_count INTEGER NOT NULL DEFAULT 0,
  no_evidence_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  CHECK (status IN ('queued', 'running', 'completed', 'completed_with_failures', 'failed')),
  CHECK (max_recipes BETWEEN 1 AND 25),
  CHECK (batch_size BETWEEN 1 AND 25),
  CHECK (scanned_count >= 0 AND suggested_count >= 0 AND no_evidence_count >= 0 AND skipped_count >= 0 AND failed_count >= 0)
);

-- Prevent multiple active runs; the worker also uses a session advisory lock.
CREATE UNIQUE INDEX IF NOT EXISTS idx_recipe_metadata_enrichment_one_active_run
  ON recipe_metadata_enrichment_runs ((1))
  WHERE status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS idx_recipe_metadata_enrichment_runs_created
  ON recipe_metadata_enrichment_runs(created_at DESC);

CREATE TABLE IF NOT EXISTS recipe_metadata_enrichment_items (
  item_id BIGSERIAL PRIMARY KEY,
  run_id UUID NOT NULL REFERENCES recipe_metadata_enrichment_runs(run_id) ON DELETE CASCADE,
  recipe_id UUID REFERENCES recipes(recipe_id) ON DELETE SET NULL,
  recipe_title TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  retry_count INTEGER NOT NULL DEFAULT 0,
  failure_streak SMALLINT NOT NULL DEFAULT 0,
  suggestion_id UUID REFERENCES recipe_metadata_suggestions(suggestion_id) ON DELETE SET NULL,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  CHECK (status IN ('pending', 'processing', 'suggested', 'no_evidence', 'skipped', 'failed')),
  CHECK (attempt_count >= 0 AND retry_count >= 0 AND failure_streak BETWEEN 0 AND 3),
  UNIQUE (run_id, recipe_id)
);
CREATE INDEX IF NOT EXISTS idx_recipe_metadata_enrichment_items_work
  ON recipe_metadata_enrichment_items(run_id, status, item_id);
CREATE INDEX IF NOT EXISTS idx_recipe_metadata_enrichment_items_recipe
  ON recipe_metadata_enrichment_items(recipe_id, created_at DESC);
