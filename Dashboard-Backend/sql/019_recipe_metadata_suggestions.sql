CREATE TABLE IF NOT EXISTS recipe_metadata_suggestions (
  suggestion_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id UUID NOT NULL REFERENCES recipes(recipe_id) ON DELETE CASCADE,
  suggested_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  suggestions JSONB NOT NULL,
  expected_values JSONB NOT NULL,
  source VARCHAR(40) NOT NULL DEFAULT 'manual',
  status VARCHAR(20) NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  CHECK (jsonb_typeof(suggestions) = 'object'),
  CHECK (status IN ('pending', 'approved', 'rejected'))
);
CREATE INDEX IF NOT EXISTS idx_recipe_metadata_suggestions_pending
  ON recipe_metadata_suggestions(created_at DESC) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_recipe_metadata_suggestions_recipe
  ON recipe_metadata_suggestions(recipe_id, created_at DESC);

CREATE TABLE IF NOT EXISTS recipe_metadata_suggestion_history (
  history_id BIGSERIAL PRIMARY KEY,
  suggestion_id UUID NOT NULL REFERENCES recipe_metadata_suggestions(suggestion_id) ON DELETE CASCADE,
  actor_id INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  action VARCHAR(30) NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_recipe_metadata_suggestion_history_suggestion
  ON recipe_metadata_suggestion_history(suggestion_id, created_at);
