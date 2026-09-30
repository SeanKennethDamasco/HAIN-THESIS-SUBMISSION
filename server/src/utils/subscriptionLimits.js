import { query } from "../../db.js";

// ─── Tier Limits (match exactly the in-app Freemium/Basic/Pro screens) ────────

export const TIER_LIMITS = {
  // Freemium (free)
  free: {
    pantry_items: 30,                      // Store up to 30 pantry ingredients
    ai_suggestions_per_week: 10,           // Get AI recipe suggestions (10x per week)
    cooking_instruction_recipes: 5,        // View cooking instructions for up to 5 recipes
    substitutions_per_recipe: 3,           // Suggest ingredient substitutions (3 per recipe)
    grocery_items: 50,                     // Manage grocery list (up to 50 items)
    grocery_folders: 5,                    // across 5 folders
    cooking_assistant_per_week: 30,        // Chat with cooking assistant (30 queries per week)
    ai_meal_plans_per_month: 3,            // Generate AI-based meal plans (3 per month)
    meal_slot_dishes: 1,                   // Assign 1 dish per meal slot
    bookmarks: 15,                         // Save up to 15 recipes
    bookmark_folders: 5,                   // across 5 folders
    recipe_drafts_per_week: 5,             // AI recipe writer (5x per week)
  },
  // Basic
  basic: {
    pantry_items: 75,
    ai_suggestions_per_week: 50,
    cooking_instruction_recipes: Infinity,
    substitutions_per_recipe: 10,
    grocery_items: Infinity,
    grocery_folders: 20,
    cooking_assistant_per_week: 100,
    ai_meal_plans_per_month: Infinity,
    meal_slot_dishes: 3,
    bookmarks: 75,
    bookmark_folders: 20,
    recipe_drafts_per_week: 20,
  },
  // Pro / Premium
  premium: {
    pantry_items: Infinity,
    ai_suggestions_per_week: Infinity,
    cooking_instruction_recipes: Infinity,
    substitutions_per_recipe: Infinity,
    grocery_items: Infinity,
    grocery_folders: Infinity,
    cooking_assistant_per_week: Infinity,
    ai_meal_plans_per_month: Infinity,
    meal_slot_dishes: 7,
    bookmarks: Infinity,
    bookmark_folders: Infinity,
    recipe_drafts_per_week: Infinity,
  },
  pro: {
    pantry_items: Infinity,
    ai_suggestions_per_week: Infinity,
    cooking_instruction_recipes: Infinity,
    substitutions_per_recipe: Infinity,
    grocery_items: Infinity,
    grocery_folders: Infinity,
    cooking_assistant_per_week: Infinity,
    ai_meal_plans_per_month: Infinity,
    meal_slot_dishes: 7,
    bookmarks: Infinity,
    bookmark_folders: Infinity,
    recipe_drafts_per_week: Infinity,
  },
};

export function getLimits(tier) {
  return TIER_LIMITS[tier] || TIER_LIMITS.free;
}

// ─── Fetch user's subscription tier from DB ───────────────────────────────────

export async function getUserTier(userId) {
  // A paid plan past its end date counts as free right away — the hourly
  // expiry job (payment.js → expireSubscriptions) resets the stored tier.
  const result = await query(
    `SELECT CASE
              WHEN subscription_expires_at IS NOT NULL AND subscription_expires_at <= NOW()
                THEN 'free'
              ELSE subscription_tier
            END AS subscription_tier
     FROM users WHERE user_id = $1`,
    [userId],
  );
  return result.rows[0]?.subscription_tier || "free";
}

// ─── Create feature_usage table (call once on server startup) ─────────────────

export async function initFeatureUsageTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS feature_usage (
      id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id     UUID NOT NULL,
      feature     TEXT NOT NULL,
      meta        TEXT,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // Add meta column if the table was created before it was defined
  await query(`ALTER TABLE feature_usage ADD COLUMN IF NOT EXISTS meta TEXT`);
  await query(`
    CREATE INDEX IF NOT EXISTS feature_usage_user_feature_time
    ON feature_usage (user_id, feature, created_at)
  `);

  // Drop the unique constraint if it exists — pantry allows multiple entries
  // of the same ingredient (each row is independently addressable by pantry_id)
  await query(`
    ALTER TABLE user_pantry
    DROP CONSTRAINT IF EXISTS user_pantry_user_ingredient_unique
  `);
}

// ─── Track a feature use ──────────────────────────────────────────────────────

export async function trackUsage(userId, feature, meta = null) {
  await query(
    `INSERT INTO feature_usage (user_id, feature, meta) VALUES ($1, $2, $3)`,
    [userId, feature, meta],
  );
}

// ─── Count feature uses this week ─────────────────────────────────────────────

export async function getWeeklyUsageCount(userId, feature) {
  const result = await query(
    `SELECT COUNT(*) AS count
     FROM feature_usage
     WHERE user_id = $1
       AND feature = $2
       AND created_at >= date_trunc('week', NOW())`,
    [userId, feature],
  );
  return parseInt(result.rows[0]?.count || "0");
}

// ─── Count feature uses this month ────────────────────────────────────────────

export async function getMonthlyUsageCount(userId, feature) {
  const result = await query(
    `SELECT COUNT(*) AS count
     FROM feature_usage
     WHERE user_id = $1
       AND feature = $2
       AND created_at >= date_trunc('month', NOW())`,
    [userId, feature],
  );
  return parseInt(result.rows[0]?.count || "0");
}

// ─── Count distinct unique values (for e.g. unique recipes cooked) ─────────────

export async function getDistinctUsageCount(userId, feature) {
  const result = await query(
    `SELECT COUNT(DISTINCT meta) AS count
     FROM feature_usage
     WHERE user_id = $1
       AND feature = $2`,
    [userId, feature],
  );
  return parseInt(result.rows[0]?.count || "0");
}

// ─── Check if a specific meta value has already been tracked ──────────────────

export async function hasTrackedMeta(userId, feature, meta) {
  const result = await query(
    `SELECT 1 FROM feature_usage WHERE user_id = $1 AND feature = $2 AND meta = $3 LIMIT 1`,
    [userId, feature, meta],
  );
  return result.rows.length > 0;
}

// ─── Convenience: check weekly cap ────────────────────────────────────────────

export async function checkWeeklyLimit(userId, tier, feature, limitKey) {
  const limits = getLimits(tier);
  const cap = limits[limitKey];
  if (cap === Infinity) return { allowed: true };

  const used = await getWeeklyUsageCount(userId, feature);
  if (used >= cap) {
    return { allowed: false, used, cap };
  }
  return { allowed: true, used, cap };
}

// ─── Convenience: check monthly cap ───────────────────────────────────────────

export async function checkMonthlyLimit(userId, tier, feature, limitKey) {
  const limits = getLimits(tier);
  const cap = limits[limitKey];
  if (cap === Infinity) return { allowed: true };

  const used = await getMonthlyUsageCount(userId, feature);
  if (used >= cap) {
    return { allowed: false, used, cap };
  }
  return { allowed: true, used, cap };
}

// ─── Convenience: check unique-item cap (e.g. unique recipes cooked) ──────────

export async function checkDistinctLimit(userId, tier, feature, limitKey, newMeta) {
  const limits = getLimits(tier);
  const cap = limits[limitKey];
  if (cap === Infinity) return { allowed: true };

  // If already tracked this exact item, it doesn't consume a new slot
  const alreadyTracked = await hasTrackedMeta(userId, feature, newMeta);
  if (alreadyTracked) return { allowed: true, alreadySeen: true };

  const used = await getDistinctUsageCount(userId, feature);
  if (used >= cap) {
    return { allowed: false, used, cap };
  }
  return { allowed: true, used, cap };
}
