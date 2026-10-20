import { query } from "../../db.js";
import { exportFileName, pickModuleKeys } from "../utils/dataExportHelpers.js";

export { exportFileName };

/**
 * "Download your data": a user picks which parts of HAIN they want, and we
 * collect only their own rows for those parts into one JSON file.
 *
 * Every query here is scoped to the signed-in user's id. Secrets and
 * internal fields (password hash, Google id, admin flags, moderation
 * classifier internals, payment source ids) are never included.
 */

// Large accounts still get a complete-enough file without one export
// holding the database (or an email attachment) hostage.
const ROW_LIMIT = 10000;

// Some tables are created lazily by their feature, so a fresh database may
// not have them yet. A missing table just means "nothing to export".
async function rows(sql, params) {
  try {
    const result = await query(sql, params);
    return result.rows;
  } catch (err) {
    if (err?.code === "42P01") return [];
    throw err;
  }
}

async function count(sql, params) {
  const result = await rows(sql, params);
  return Number(result[0]?.n ?? 0);
}

// Sum of several counts, each on its own so one missing table doesn't
// zero out the others.
async function countAll(userId, sqls) {
  const counts = await Promise.all(sqls.map((sql) => count(sql, [userId])));
  return counts.reduce((a, b) => a + b, 0);
}

/**
 * The parts of the app a user can export, in the order shown in the app.
 * `count` powers the "12 items" hint in the picker; `collect` builds the data.
 */
export const EXPORT_MODULES = [
  {
    key: "profile",
    label: "Profile & preferences",
    description: "Account details, allergens, dietary choices and interests",
    count: async () => 1,
    collect: async (userId) => {
      const [user] = await rows(
        `SELECT user_id, email, username, display_name, first_name, last_name,
                date_of_birth, gender, address, bio, profile_image_url, cover_image_url,
                preferred_language, dietary_restrictions, allergen_profile, allergens,
                interests, disliked_foods, food_preferences, follow_requests_required,
                subscription_tier, subscription_expires_at, email_verified_at,
                last_login_at, created_at, updated_at
         FROM users WHERE user_id = $1`,
        [userId],
      );
      return user ?? null;
    },
  },
  {
    key: "posts",
    label: "Posts",
    description: "Recipes and posts you shared, with their review status",
    count: (userId) => count(`SELECT COUNT(*) n FROM posts WHERE user_id = $1`, [userId]),
    collect: (userId) =>
      rows(
        `SELECT id, post_type, title, description, image_url, video_url, tags,
                ingredients, instructions, step_images, cuisine, cooking_time, servings,
                meal_type, course_type, food_category, allergens, dietary_tags, substitutions,
                visibility, status, rejection_reason, likes_count, comments_count,
                is_active, created_at, updated_at
         FROM posts WHERE user_id = $1
         ORDER BY created_at DESC LIMIT ${ROW_LIMIT}`,
        [userId],
      ),
  },
  {
    key: "comments",
    label: "Comments",
    description: "Comments and replies you wrote",
    count: (userId) => count(`SELECT COUNT(*) n FROM post_comments WHERE user_id = $1`, [userId]),
    collect: (userId) =>
      rows(
        `SELECT id, post_id, parent_comment_id, content, media_url, media_type,
                is_active, created_at, edited_at
         FROM post_comments WHERE user_id = $1
         ORDER BY created_at DESC LIMIT ${ROW_LIMIT}`,
        [userId],
      ),
  },
  {
    key: "activity",
    label: "Likes & saved",
    description: "Posts and comments you liked, saved posts and saved recipes",
    count: (userId) =>
      countAll(userId, [
        `SELECT COUNT(*) n FROM post_likes WHERE user_id = $1`,
        `SELECT COUNT(*) n FROM post_bookmarks WHERE user_id = $1`,
        `SELECT COUNT(*) n FROM recipe_bookmarks WHERE user_id = $1`,
      ]),
    collect: async (userId) => {
      const [likedPosts, likedComments, savedPosts, savedRecipes] = await Promise.all([
        rows(
          `SELECT pl.post_id, p.title AS post_title, pl.created_at AS liked_at
           FROM post_likes pl LEFT JOIN posts p ON p.id = pl.post_id
           WHERE pl.user_id = $1 ORDER BY pl.created_at DESC LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
        rows(
          `SELECT comment_id, created_at AS liked_at
           FROM comment_likes WHERE user_id = $1 ORDER BY created_at DESC LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
        rows(
          `SELECT pb.post_id, p.title AS post_title, pb.created_at AS saved_at
           FROM post_bookmarks pb LEFT JOIN posts p ON p.id = pb.post_id
           WHERE pb.user_id = $1 ORDER BY pb.created_at DESC LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
        rows(
          `SELECT rb.recipe_id, r.title AS recipe_title, rb.saved_via, rb.created_at AS saved_at
           FROM recipe_bookmarks rb LEFT JOIN recipes r ON r.recipe_id = rb.recipe_id
           WHERE rb.user_id = $1 ORDER BY rb.created_at DESC LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
      ]);
      return {
        liked_posts: likedPosts,
        liked_comments: likedComments,
        saved_posts: savedPosts,
        saved_recipes: savedRecipes,
      };
    },
  },
  {
    key: "connections",
    label: "Followers & following",
    description: "People you follow, your followers, and who you blocked or muted",
    count: (userId) =>
      count(
        `SELECT COUNT(*) n FROM user_followers WHERE follower_id = $1 OR following_id = $1`,
        [userId],
      ),
    collect: async (userId) => {
      const [following, followers, hidden] = await Promise.all([
        rows(
          `SELECT u.username, u.display_name, f.status, f.created_at AS since
           FROM user_followers f JOIN users u ON u.user_id = f.following_id
           WHERE f.follower_id = $1 ORDER BY f.created_at DESC LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
        rows(
          `SELECT u.username, u.display_name, f.status, f.created_at AS since
           FROM user_followers f JOIN users u ON u.user_id = f.follower_id
           WHERE f.following_id = $1 ORDER BY f.created_at DESC LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
        rows(
          `SELECT
             (SELECT COALESCE(json_agg(json_build_object('username', b.username, 'display_name', b.display_name)), '[]'::json)
                FROM users b WHERE b.user_id::text = ANY(COALESCE(u.blocked_users::text[], '{}'))) AS blocked,
             (SELECT COALESCE(json_agg(json_build_object('username', m.username, 'display_name', m.display_name)), '[]'::json)
                FROM users m WHERE m.user_id::text = ANY(COALESCE(u.muted_users::text[], '{}'))) AS muted
           FROM users u WHERE u.user_id = $1`,
          [userId],
        ),
      ]);
      return {
        following,
        followers,
        blocked: hidden[0]?.blocked ?? [],
        muted: hidden[0]?.muted ?? [],
      };
    },
  },
  {
    key: "meal_plans",
    label: "Meal plans",
    description: "Your meal plans and the dishes scheduled in them",
    count: (userId) => count(`SELECT COUNT(*) n FROM meal_plan_groups WHERE user_id = $1`, [userId]),
    collect: async (userId) => {
      const [groups, items] = await Promise.all([
        rows(
          `SELECT group_id, title, start_date, end_date, use_pantry, is_ai_generated, is_active, created_at
           FROM meal_plan_groups WHERE user_id = $1
           ORDER BY start_date DESC NULLS LAST LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
        rows(
          `SELECT mi.group_id, mi.scheduled_date, mi.meal_type, mi.servings, mi.is_completed,
                  r.title AS recipe_title, mi.recipe_id
           FROM meal_plan_items mi
           JOIN meal_plan_groups g ON g.group_id = mi.group_id
           LEFT JOIN recipes r ON r.recipe_id = mi.recipe_id
           WHERE g.user_id = $1
           ORDER BY mi.scheduled_date, mi.meal_type LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
      ]);
      const byGroup = new Map(groups.map((g) => [g.group_id, { ...g, meals: [] }]));
      for (const { group_id, ...meal } of items) byGroup.get(group_id)?.meals.push(meal);
      return [...byGroup.values()];
    },
  },
  {
    key: "pantry",
    label: "Pantry",
    description: "Ingredients in your pantry, amounts and expiry dates",
    count: (userId) => count(`SELECT COUNT(*) n FROM user_pantry WHERE user_id = $1`, [userId]),
    collect: (userId) =>
      rows(
        `SELECT i.name_en AS ingredient, i.category, up.quantity, up.unit, up.expiry_date,
                up.purchase_date, up.purchase_price, up.storage_location, up.notes,
                up.is_low_stock, up.created_at, up.updated_at
         FROM user_pantry up LEFT JOIN ingredients i ON i.ingredient_id = up.ingredient_id
         WHERE up.user_id = $1 ORDER BY i.name_en LIMIT ${ROW_LIMIT}`,
        [userId],
      ),
  },
  {
    key: "grocery",
    label: "Grocery list",
    description: "Items on your grocery list and what you bought",
    count: (userId) => count(`SELECT COUNT(*) n FROM grocery_lists WHERE user_id = $1`, [userId]),
    collect: (userId) =>
      rows(
        `SELECT i.name_en AS ingredient, i.category, g.quantity, g.unit, g.estimated_cost,
                g.actual_cost, g.is_purchased, g.purchased_at, g.notes, g.priority, g.created_at
         FROM grocery_lists g LEFT JOIN ingredients i ON i.ingredient_id = g.ingredient_id
         WHERE g.user_id = $1 ORDER BY g.created_at DESC LIMIT ${ROW_LIMIT}`,
        [userId],
      ),
  },
  {
    key: "food_log",
    label: "Food log",
    description: "What you logged eating each day",
    count: (userId) =>
      count(`SELECT COUNT(*) n FROM food_log_days WHERE user_id = $1`, [String(userId)]),
    collect: (userId) =>
      rows(
        `SELECT log_date, data, updated_at FROM food_log_days
         WHERE user_id = $1 ORDER BY log_date DESC LIMIT ${ROW_LIMIT}`,
        [String(userId)],
      ),
  },
  {
    key: "ino",
    label: "Ino chats & suggestions",
    description: "Your conversations with Ino and the meals it suggested",
    count: (userId) =>
      countAll(userId, [
        `SELECT COUNT(*) n FROM ino_chat_messages WHERE user_id = $1`,
        `SELECT COUNT(*) n FROM ai_suggestions WHERE user_id = $1`,
      ]),
    collect: async (userId) => {
      const [messages, suggestions] = await Promise.all([
        rows(
          `SELECT recipe_key AS conversation, role, text, created_at
           FROM ino_chat_messages WHERE user_id = $1
           ORDER BY created_at LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
        rows(
          `SELECT recipe_title, recipe_description, ingredients_list, missing_ingredients,
                  cooking_instructions, prep_time_minutes, cook_time_minutes, servings,
                  nutritional_estimate, cuisine_type, difficulty_level, estimated_cost_php,
                  user_accepted, user_cooked, user_rating, created_at
           FROM ai_suggestions WHERE user_id = $1
           ORDER BY created_at DESC LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
      ]);
      return { chat_messages: messages, meal_suggestions: suggestions };
    },
  },
  {
    key: "billing",
    label: "Subscription & billing",
    description: "Your plan and every GCash payment",
    count: (userId) => count(`SELECT COUNT(*) n FROM pending_payments WHERE user_id = $1`, [userId]),
    collect: async (userId) => {
      const [plan, payments] = await Promise.all([
        rows(
          `SELECT COALESCE(subscription_tier, 'free') AS tier, subscription_expires_at AS expires_at
           FROM users WHERE user_id = $1`,
          [userId],
        ),
        rows(
          `SELECT plan, billing_period, amount, status, payment_id, created_at, updated_at
           FROM pending_payments WHERE user_id = $1
           ORDER BY created_at DESC LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
      ]);
      return {
        plan: plan[0] ?? { tier: "free", expires_at: null },
        payments: payments.map((p) => ({
          plan: p.plan,
          billing_period: p.billing_period,
          amount_php: p.amount / 100, // stored in centavos
          method: "GCash",
          status: p.status,
          reference: p.payment_id,
          created_at: p.created_at,
          paid_at: p.status === "paid" ? p.updated_at : null,
        })),
      };
    },
  },
  {
    key: "notifications",
    label: "Notifications",
    description: "Notifications HAIN sent you",
    count: (userId) => count(`SELECT COUNT(*) n FROM notifications WHERE user_id = $1`, [userId]),
    collect: (userId) =>
      rows(
        `SELECT type, category, title, message, is_read, read_at, created_at
         FROM notifications WHERE user_id = $1
         ORDER BY created_at DESC LIMIT ${ROW_LIMIT}`,
        [userId],
      ),
  },
  {
    key: "support",
    label: "Help & reports",
    description: "Support tickets you sent and content you reported",
    count: (userId) =>
      countAll(userId, [
        `SELECT COUNT(*) n FROM help_tickets WHERE user_id = $1`,
        `SELECT COUNT(*) n FROM reports WHERE reporter_user_id = $1`,
      ]),
    collect: async (userId) => {
      const [tickets, reports] = await Promise.all([
        rows(
          `SELECT subject, message, status, admin_reply, replied_at, created_at
           FROM help_tickets WHERE user_id = $1
           ORDER BY created_at DESC LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
        rows(
          `SELECT report_type, target_subtype, reason_category, reason_text, status, resolution, created_at
           FROM reports WHERE reporter_user_id = $1
           ORDER BY created_at DESC LIMIT ${ROW_LIMIT}`,
          [userId],
        ),
      ]);
      return { help_tickets: tickets, reports_filed: reports };
    },
  },
];

const MODULES_BY_KEY = new Map(EXPORT_MODULES.map((m) => [m.key, m]));

/** Keeps only known module keys, de-duplicated, in the app's order. */
export function normalizeModuleKeys(keys) {
  return pickModuleKeys(keys, EXPORT_MODULES.map((m) => m.key));
}

/** The picker list: each module with how many items the user has in it. */
export async function listExportModules(userId) {
  return Promise.all(
    EXPORT_MODULES.map(async (m) => ({
      key: m.key,
      label: m.label,
      description: m.description,
      count: await m.count(userId).catch(() => null),
    })),
  );
}

/** Builds the export for the chosen modules. */
export async function buildDataExport(userId, moduleKeys) {
  const keys = normalizeModuleKeys(moduleKeys);
  const data = {};
  // One module at a time keeps the database pool free for other users.
  for (const key of keys) {
    data[key] = await MODULES_BY_KEY.get(key).collect(userId);
  }
  return {
    app: "HAIN",
    format_version: 1,
    exported_at: new Date().toISOString(),
    modules: keys.map((k) => ({ key: k, label: MODULES_BY_KEY.get(k).label })),
    data,
  };
}
