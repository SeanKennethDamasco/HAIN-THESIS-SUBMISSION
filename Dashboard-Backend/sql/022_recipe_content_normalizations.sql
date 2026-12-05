CREATE TABLE IF NOT EXISTS recipe_content_normalizations (
  normalization_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id UUID NOT NULL REFERENCES recipes(recipe_id) ON DELETE CASCADE,
  requested_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  agent_id TEXT,
  original_values JSONB NOT NULL,
  proposed_values JSONB NOT NULL,
  changes JSONB NOT NULL DEFAULT '[]'::jsonb,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata_suggestion_id UUID REFERENCES recipe_metadata_suggestions(suggestion_id) ON DELETE SET NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  CHECK (jsonb_typeof(proposed_values) = 'object'),
  CHECK (status IN ('pending', 'approved', 'rejected'))
);
CREATE INDEX IF NOT EXISTS idx_recipe_content_normalizations_recipe
  ON recipe_content_normalizations(recipe_id, created_at DESC);
-- One open proposal per recipe keeps approval stale-checks unambiguous.
CREATE UNIQUE INDEX IF NOT EXISTS idx_recipe_content_normalizations_one_pending
  ON recipe_content_normalizations(recipe_id) WHERE status = 'pending';
