-- Migration: Add dietary_preferences and user_dietary_preferences tables
-- Run this on your Neon database before deploying the server changes.

-- 1. Lookup table for all available dietary preference options
CREATE TABLE IF NOT EXISTS dietary_preferences (
  id          SERIAL PRIMARY KEY,
  key         VARCHAR(50) UNIQUE NOT NULL,
  label       VARCHAR(100) NOT NULL,
  description TEXT,
  created_at  TIMESTAMPTZ DEFAULT now()
);

-- 2. Seed the diet options
INSERT INTO dietary_preferences (key, label, description) VALUES
  ('vegetarian',      'Vegetarian',      'No meat, poultry, and fish, but includes eggs and dairy.'),
  ('vegan',           'Vegan',           'No animal products, including meat, dairy, eggs, etc.'),
  ('low-carb',        'Low-Carb',        'Low-carb, focusing on protein and fats instead.'),
  ('dairy-free',      'Dairy-Free',      'No dairy products due to lactose intolerance.'),
  ('soy-free',        'Soy-Free',        'Excludes all forms of soy and soy-based ingredients.'),
  ('gluten-free',     'Gluten-Free',     'Avoids gluten, a protein found in wheat, barley, and rye.'),
  ('pescatarian',     'Pescatarian',     'No meat except fish and other seafood.'),
  ('halal',           'Halal',           'Follows Islamic dietary laws, no pork or alcohol.'),
  ('no-restrictions', 'No Restrictions', 'No specific dietary restrictions or preferences.')
ON CONFLICT (key) DO NOTHING;

-- 3. Junction table linking users to their selected dietary preferences
CREATE TABLE IF NOT EXISTS user_dietary_preferences (
  user_id               UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  dietary_preference_id INT  NOT NULL REFERENCES dietary_preferences(id) ON DELETE CASCADE,
  created_at            TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (user_id, dietary_preference_id)
);

-- 4. (Optional) Migrate existing food_preferences JSONB data into the new table
--    Run this only if users already have data in the old food_preferences column.
INSERT INTO user_dietary_preferences (user_id, dietary_preference_id)
SELECT
  u.user_id,
  dp.id
FROM users u
CROSS JOIN LATERAL jsonb_array_elements_text(
  CASE
    WHEN u.food_preferences IS NOT NULL AND jsonb_typeof(u.food_preferences) = 'array'
    THEN u.food_preferences
    ELSE '[]'::jsonb
  END
) AS pref_key
JOIN dietary_preferences dp ON dp.key = pref_key
ON CONFLICT DO NOTHING;
