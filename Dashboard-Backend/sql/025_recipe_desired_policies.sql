-- Batch 7B: provider-neutral desired recipe policies. No active policy is seeded.
-- The live importer does not read this table. Run with the dedicated transactional runner only after approval.
CREATE TABLE IF NOT EXISTS recipe_desired_policies (
  policy_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
  status VARCHAR(12) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'retired')),
  criteria JSONB NOT NULL CHECK (jsonb_typeof(criteria) = 'object'),
  created_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  activated_by INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  activated_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_recipe_desired_policies_one_draft
  ON recipe_desired_policies ((1)) WHERE status = 'draft';
CREATE UNIQUE INDEX IF NOT EXISTS idx_recipe_desired_policies_one_active
  ON recipe_desired_policies ((1)) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_recipe_desired_policies_created
  ON recipe_desired_policies (created_at DESC);
