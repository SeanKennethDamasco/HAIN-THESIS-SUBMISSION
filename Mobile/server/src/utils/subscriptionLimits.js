import { query } from "../../db.js";

// ─── Tier Limits (Table 2 "HAIN Subscription Limits" in the paper) ──────────
//
//  Feature                         Freemium      Basic         Pro
//  Newsfeed: post & browse         unlimited     unlimited     unlimited
//  Newsfeed: ads                   yes           no            no
//  Pantry storage                  30 items      75 items      unlimited
//  AI recipe pulls                 10 / week     50 / week     unlimited
//  Search / browse recipes         limited       unlimited     unlimited
//  Cooking instructions (Cook)     unlimited     unlimited     unlimited
//  Substitutions                   3 / recipe    10 / recipe   unlimited
//  Grocery folders / items         5 / 50        20 / unlim.   unlimited
//  Cooking chatbot (Ino)           5 / day       100 / week    unlimited
//  AI meal plan generation         3 / week      unlimited     unlimited
//  Dishes per meal slot            1             up to 7       unlimited
//  Food log label and entry        5 / day       15 / day      unlimited
//  Allergens & dietary             unlimited     unlimited     unlimited
//
// Keep mobile/src/constants/planLimits.ts in step with this table.

const PRO_LIMITS = {
  show_ads: false,
  pantry_items: Infinity,
  ai_suggestions_per_week: Infinity,
  recipe_search_results: Infinity,
  cooking_instruction_recipes: Infinity,
  substitutions_per_recipe: Infinity,
  grocery_items: Infinity,
  grocery_folders: Infinity,
  cooking_assistant_per_week: Infinity,
  cooking_assistant_per_day: Infinity,
  ai_meal_plans_per_week: Infinity,
  meal_slot_dishes: Infinity,
  food_log_entries_per_day: Infinity,
  bookmarks: Infinity,
  bookmark_folders: Infinity,
  recipe_drafts_per_week: Infinity,
};

export const TIER_LIMITS = {
  // Freemium (free)
  free: {
    show_ads: true,                        // Newsfeed shows sponsored cards
    pantry_items: 30,                      // Store up to 30 pantry ingredients
    ai_suggestions_per_week: 10,           // AI recipe pulls (10 per week)
    recipe_search_results: 20,             // "Limited" search/browse: top 20 results per search
    cooking_instruction_recipes: Infinity, // Cooking instructions are unlimited on every plan
    substitutions_per_recipe: 3,           // Ingredient substitutions (3 per recipe)
    grocery_items: 50,                     // Grocery list (up to 50 items)
    grocery_folders: 5,                    // across 5 folders
    cooking_assistant_per_week: Infinity,  // (Freemium's Ino limit is per day, below)
    cooking_assistant_per_day: 5,          // Ino chat + voice: 5 prompts per day
    ai_meal_plans_per_week: 3,             // AI meal plan generation (3 per week)
    meal_slot_dishes: 1,                   // 1 dish per meal slot
    food_log_entries_per_day: 5,           // Food log (5 entries per day)
    bookmarks: 15,                         // Save up to 15 recipes
    bookmark_folders: 5,                   // across 5 folders
    recipe_drafts_per_week: 5,             // AI recipe writer (5 per week)
  },
  // Basic
  basic: {
    show_ads: false,
    pantry_items: 75,
    ai_suggestions_per_week: 50,
    recipe_search_results: Infinity,
    cooking_instruction_recipes: Infinity,
    substitutions_per_recipe: 10,
    grocery_items: Infinity,
    grocery_folders: 20,
    cooking_assistant_per_week: 100,
    cooking_assistant_per_day: Infinity,
    ai_meal_plans_per_week: Infinity,
    meal_slot_dishes: 7,
    food_log_entries_per_day: 15,
    bookmarks: 75,
    bookmark_folders: 20,
    recipe_drafts_per_week: 20,
  },
  // Pro ("premium" is the older name for the same plan)
  pro: PRO_LIMITS,
  premium: PRO_LIMITS,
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

// ─── Count feature uses today (Philippine time) ──────────────────────────────

export async function getDailyUsageCount(userId, feature) {
  // "Today" starts at midnight in Manila, not at 08:00 (UTC midnight).
  const result = await query(
    `SELECT COUNT(*) AS count
     FROM feature_usage
     WHERE user_id = $1
       AND feature = $2
       AND created_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Manila') AT TIME ZONE 'Asia/Manila'`,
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

// ─── Convenience: check daily cap ─────────────────────────────────────────────

export async function checkDailyLimit(userId, tier, feature, limitKey) {
  const cap = getLimits(tier)[limitKey];
  if (cap === undefined || cap === Infinity) return { allowed: true };
  const used = await getDailyUsageCount(userId, feature);
  return used >= cap ? { allowed: false, used, cap } : { allowed: true, used, cap };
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
