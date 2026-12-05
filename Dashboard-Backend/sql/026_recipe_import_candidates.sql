-- Batch 7C candidate holding area. PREPARED ONLY; do not apply without a separate deployment preflight.
-- This table does not change recipes, imports, cursors, or vector jobs.
CREATE TABLE IF NOT EXISTS recipe_import_candidates (
  candidate_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider VARCHAR(50) NOT NULL,
  external_recipe_id VARCHAR(100) NOT NULL,
  source_target VARCHAR(50) NOT NULL,
  policy_id UUID NOT NULL REFERENCES recipe_desired_policies(policy_id) ON DELETE RESTRICT,
  policy_version BIGINT NOT NULL,
  policy_snapshot JSONB NOT NULL CHECK (jsonb_typeof(policy_snapshot) = 'object'),
  raw_candidate JSONB NOT NULL CHECK (jsonb_typeof(raw_candidate) = 'object'),
  normalized_candidate JSONB NOT NULL CHECK (jsonb_typeof(normalized_candidate) = 'object'),
  candidate_evidence JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(candidate_evidence) = 'object'),
  decision_details JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(decision_details) = 'array'),
  evaluation_result VARCHAR(20) NOT NULL CHECK (evaluation_result IN ('MATCH', 'REJECT', 'REVIEW_REQUIRED')),
  status VARCHAR(20) NOT NULL CHECK (status IN ('matched', 'rejected', 'review_required', 'promoted', 'duplicate', 'dismissed')),
  reason TEXT NOT NULL,
  reviewed_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  review_action VARCHAR(20),
  reviewed_at TIMESTAMPTZ,
  promoted_recipe_id UUID REFERENCES recipes(recipe_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, external_recipe_id, policy_id),
  CHECK (status <> 'promoted' OR promoted_recipe_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_recipe_import_candidates_review
  ON recipe_import_candidates (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recipe_import_candidates_source
  ON recipe_import_candidates (provider, external_recipe_id);
