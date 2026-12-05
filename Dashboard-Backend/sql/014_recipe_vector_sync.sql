CREATE TABLE IF NOT EXISTS recipe_vector_sync_jobs (
  -- Intentionally no FK: a deleted recipe must leave a job so the worker can
  -- remove its stable Pinecone vector after the database row is gone.
  recipe_id UUID PRIMARY KEY,
  generation BIGINT NOT NULL DEFAULT 1,
  completed_generation BIGINT NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_until TIMESTAMPTZ,
  lease_token UUID,
  last_error TEXT,
  last_error_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (completed_generation >= 0 AND completed_generation <= generation)
);

CREATE INDEX IF NOT EXISTS idx_recipe_vector_sync_jobs_ready
  ON recipe_vector_sync_jobs(next_attempt_at, locked_until)
  WHERE completed_generation < generation;

-- Backfill only externally imported recipes. The pre-existing HAIN dataset
-- remains untouched and keeps its current Pinecone state.
INSERT INTO recipe_vector_sync_jobs (recipe_id)
SELECT recipe_id FROM recipe_import_sources
ON CONFLICT (recipe_id) DO NOTHING;
