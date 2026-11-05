-- Allergen metadata needs Super Admin approval, so it is stored as its own
-- suggestion and linked separately from the rest of the normalization metadata.
ALTER TABLE recipe_content_normalizations
  ADD COLUMN IF NOT EXISTS allergen_suggestion_id UUID REFERENCES recipe_metadata_suggestions(suggestion_id) ON DELETE SET NULL;
