import { Router } from "express";
import pool, { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import {
  getUserTier,
  getLimits,
  checkWeeklyLimit,
  trackUsage,
} from "../utils/subscriptionLimits.js";
import { canonicalIngredientName, normalizeIngredients } from "../utils/recipeIngredients.js";
import { isStandardMealType, recipeSupportsMealType } from "../utils/mealTypes.js";
import { isSameIngredient } from "../utils/ingredientMatch.js";
import { recipeAllergenConflicts, wordMatchedAllergens } from "../utils/allergens.js";
import {
  hasMatchableInterests,
  interestCuisineValues,
  interestMatches,
  loadFoodProfile,
  recipeFitsProfile,
} from "../utils/foodProfile.js";

const router = Router();
router.use(authMiddleware);

// Helper: safely format a pg DATE value as "YYYY-MM-DD"
function toDateString(val) {
  if (!val) return null;
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, "0");
    const d = String(val.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return String(val).split("T")[0];
}

function isValidDateString(val) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;

  const [year, month, day] = val.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const INGREDIENT_SYNONYM_GROUPS = [
  ["chicken", "manok"],
  ["egg", "eggs", "itlog"],
  ["pork", "baboy"],
  ["beef", "baka"],
  ["fish", "isda"],
  ["shrimp", "hipon"],
  ["squid", "pusit"],
  ["garlic", "bawang"],
  ["onion", "sibuyas"],
  ["tomato", "kamatis"],
  ["rice", "kanin", "bigas"],
  ["vinegar", "suka"],
  ["soy sauce", "toyo"],
  ["salt", "asin"],
  ["pepper", "paminta"],
  ["coconut milk", "gata"],
  ["hotdog", "hot dog"],
];

function normalizeIngredientText(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ");
}

function tokenizeIngredientText(value) {
  return normalizeIngredientText(value)
    .split(" ")
    .map((token) => token.trim())
    .filter(Boolean);
}

function getIngredientVariants(value) {
  const normalized = normalizeIngredientText(value);
  const variants = new Set([normalized, canonicalIngredientName(value)]);

  for (const group of INGREDIENT_SYNONYM_GROUPS) {
    const normalizedGroup = group.map(normalizeIngredientText);
    if (normalizedGroup.includes(normalized)) {
      normalizedGroup.forEach((item) => variants.add(item));
    }
  }

  return Array.from(variants);
}

/**
 * Strict pantry match for scoring: the recipe ingredient is one of the
 * user's pantry items (Tagalog/English synonyms included) — "fish" doesn't
 * count for "fish sauce", "chicken" doesn't count for "chicken broth", and
 * "egg" doesn't count for "eggplant". See utils/ingredientMatch.js.
 */
export function ingredientInPantry(ingredientName, pantryNames) {
  const ingredientVariants = getIngredientVariants(ingredientName);
  return pantryNames.some((pantryName) =>
    getIngredientVariants(pantryName).some((pantryVariant) =>
      ingredientVariants.some((ingredientVariant) =>
        isSameIngredient(ingredientVariant, pantryVariant),
      ),
    ),
  );
}

// Loose match (any shared word or substring) — used for the ALLERGEN check,
// where erring on the safe side is right: an allergy to "fish" should also
// exclude a recipe with "fish sauce".
function ingredientMatchesPantry(ingredientName, pantryNames) {
  const ingredientVariants = getIngredientVariants(ingredientName);
  const ingredientTokens = new Set(
    ingredientVariants.flatMap((variant) => tokenizeIngredientText(variant)),
  );

  return pantryNames.some((pantryName) => {
    const pantryVariants = getIngredientVariants(pantryName);
    const pantryTokens = new Set(
      pantryVariants.flatMap((variant) => tokenizeIngredientText(variant)),
    );

    const hasDirectVariantMatch = ingredientVariants.some((ingredientVariant) =>
      pantryVariants.some(
        (pantryVariant) =>
          pantryVariant === ingredientVariant ||
          pantryVariant.includes(ingredientVariant) ||
          ingredientVariant.includes(pantryVariant),
      ),
    );

    if (hasDirectVariantMatch) return true;

    for (const token of ingredientTokens) {
      if (pantryTokens.has(token)) return true;
    }

    return false;
  });
}

function getRecipeIngredients(recipe) {
  // Normalized — the ingredients column holds several shapes (arrays, JSON
  // text, grouped sections), and this list feeds the allergen/dislike check.
  return normalizeIngredients(recipe.ingredients).map((ingredient) => ingredient.name);
}

function getRecipeTotalMinutes(recipe) {
  const cookingTime = String(recipe.cooking_time || "");
  const match = cookingTime.match(/(\d+)/);
  return match ? Number(match[1]) : 30;
}

function scoreRecipeForSlot({
  recipe,
  pantryNames,
  pantryWeight = 8,
  fitsInterests = false,
  favourFilipino = true,
  requestedMealType,
  globallyUsedRecipeIds,
  dailyUsedRecipeIds,
}) {
  const ingredients = getRecipeIngredients(recipe);
  const pantryMatchCount = pantryNames.length
    ? ingredients.filter((ingredient) =>
        ingredientInPantry(ingredient, pantryNames),
      ).length
    : 0;
  const missingCount = Math.max(ingredients.length - pantryMatchCount, 0);
  const exactMealTypeMatch = recipeSupportsMealType(recipe, requestedMealType);
  const totalMinutes = getRecipeTotalMinutes(recipe);

  let score = 0;
  score += exactMealTypeMatch ? 25 : 5;
  // Generated plans favour Filipino dishes (big enough to beat a small
  // pantry/time edge, not the "don't repeat" penalties below) — unless the
  // user picked a cuisine/region Interest, which then decides instead.
  if (favourFilipino && String(recipe.cuisine || "").toLowerCase() === "filipino") score += 30;
  score += pantryMatchCount * pantryWeight;
  // Dishes that fit the user's Interests (cuisine, region, quick meals…).
  // Slots already pick from those dishes first (see generateMealPlanDraft);
  // this keeps them on top when a slot has to mix.
  if (fitsInterests) score += 40;
  score -= missingCount * 2;
  score -= Math.floor(totalMinutes / 15);

  if (dailyUsedRecipeIds.has(recipe.recipe_id)) score -= 500;
  if (globallyUsedRecipeIds.has(recipe.recipe_id)) score -= 120;

  return {
    score,
    pantryMatchCount,
  };
}

function pickCandidateForSlot(rankedCandidates) {
  if (!rankedCandidates.length) return null;

  const bestScore = rankedCandidates[0].score;
  const topCandidates = rankedCandidates
    .filter((candidate) => candidate.score >= bestScore - 12)
    .slice(0, 5);

  return topCandidates[Math.floor(Math.random() * topCandidates.length)];
}

async function generateMealPlanDraft({
  userId,
  startDate,
  endDate,
  mealTypes,
  usePantry,
}) {
  const recipesResult = await query(
    `SELECT recipe_id, title, food_image, cooking_time, servings, ingredients, meal_type, course_type,
            food_category, cuisine, region, allergens, dietary_tags
     FROM recipes
     WHERE COALESCE(status, 'approved') = 'approved'
     ORDER BY title ASC`,
  );

  // The pantry always helps rank dishes; "use my pantry" makes it count more.
  const pantryNames = (
    await query(
      `SELECT i.name_en
       FROM user_pantry up
       JOIN ingredients i ON i.ingredient_id = up.ingredient_id
       WHERE up.user_id = $1`,
      [userId],
    )
  ).rows
    .map((row) => row.name_en)
    .filter(Boolean);
  const pantryWeight = usePantry ? 8 : 3;
  // Diet (Vegetarian, Halal…), allergens, dislikes and interests.
  const profile = await loadFoodProfile(userId);

  const userProfileResult = await query(
    `SELECT allergen_profile, dietary_restrictions, disliked_foods, food_preferences FROM users WHERE user_id = $1`,
    [userId],
  );
  const asList = (raw) => {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    try { const p = typeof raw === "string" ? JSON.parse(raw) : raw; return Array.isArray(p) ? p : []; } catch { return []; }
  };
  const userAllergens = asList(userProfileResult.rows[0]?.allergen_profile);
  // "Not to my liking" foods are left out like allergens (same rule as
  // /meals/suggest). food_preferences is the older field for the same list.
  const dislikedRaw = asList(userProfileResult.rows[0]?.disliked_foods);
  const userDislikes = (dislikedRaw.length > 0 ? dislikedRaw : asList(userProfileResult.rows[0]?.food_preferences))
    .map((f) => String(f).trim().toLowerCase())
    .filter(Boolean);

  // Only dishes that fit the user's diet, allergens and dislikes — ALWAYS.
  // The Settings switches that show allergen / disliked dishes in browse
  // lists never reach this: an AI-generated plan never includes them.
  const allRecipes = recipesResult.rows.filter((recipe) => recipeFitsProfile(recipe, profile));
  const recipes = userAllergens.length > 0 || userDislikes.length > 0
    ? allRecipes.filter((recipe) => {
        const recipeIngredients = getRecipeIngredients(recipe);
        // Allergen categories by meaning too — "Milk" vs a "dairy" tag,
        // "Soybean" vs toyo (see utils/allergens.js).
        const recipeAllergens = Array.isArray(recipe.allergens) ? recipe.allergens : [];
        if (recipeAllergenConflicts(userAllergens, [...recipeAllergens, ...recipeIngredients]).length > 0) {
          return false;
        }
        return ![...wordMatchedAllergens(userAllergens), ...userDislikes].some((avoid) =>
          ingredientMatchesPantry(avoid, recipeIngredients),
        );
      })
    : allRecipes;
  // Interests decide which dishes each slot picks from FIRST: with a
  // "Japanese" interest every slot gets a Japanese dish while there's one
  // for that meal not used yet today. Checked once per recipe.
  const useInterests = hasMatchableInterests(profile.interests);
  const fitsInterests = new Set(
    useInterests
      ? recipes.filter((r) => interestMatches(r, profile.interests).length > 0).map((r) => r.recipe_id)
      : [],
  );
  const favourFilipino = interestCuisineValues(profile.interests).length === 0;

  const entries = [];
  const globallyUsedRecipeIds = new Set();
  const currentDate = new Date(`${startDate}T00:00:00`);
  const lastDate = new Date(`${endDate}T00:00:00`);

  while (currentDate <= lastDate) {
    const dateKey = toDateString(currentDate);
    const dailyUsedRecipeIds = new Set();

    for (const mealType of mealTypes) {
      // Breakfast/Lunch/Dinner/Snack slots only get dishes tagged for that
      // meal — no falling back to e.g. a dinner dish for Breakfast. A custom
      // slot the user named themselves has no matching recipe tags, so it
      // can use any dish.
      const slotPool = isStandardMealType(mealType)
        ? recipes.filter((recipe) => recipeSupportsMealType(recipe, mealType))
        : recipes;
      const interestPool = slotPool.filter((recipe) => fitsInterests.has(recipe.recipe_id));
      const candidatePool = interestPool.some((recipe) => !dailyUsedRecipeIds.has(recipe.recipe_id))
        ? interestPool
        : slotPool;

      const rankedCandidates = candidatePool
        .map((recipe) => ({
          recipe,
          ...scoreRecipeForSlot({
            recipe,
            pantryNames,
            pantryWeight,
            fitsInterests: fitsInterests.has(recipe.recipe_id),
            favourFilipino,
            requestedMealType: mealType,
            globallyUsedRecipeIds,
            dailyUsedRecipeIds,
          }),
        }))
        .sort((a, b) => b.score - a.score);

      const picked = pickCandidateForSlot(rankedCandidates);
      if (!picked) continue;

      dailyUsedRecipeIds.add(picked.recipe.recipe_id);
      globallyUsedRecipeIds.add(picked.recipe.recipe_id);
      entries.push({
        scheduled_date: dateKey,
        meal_type: mealType,
        recipe_id: picked.recipe.recipe_id,
        recipe_title: picked.recipe.title,
        recipe_image: picked.recipe.food_image || null,
        recipe_time: getRecipeTotalMinutes(picked.recipe),
      });
    }

    currentDate.setDate(currentDate.getDate() + 1);
  }

  return { entries };
}

// Helper: build MealPlan response from a group row + items rows
function buildMealPlanResponse(group, items) {
  const dayMap = {};
  for (const item of items) {
    const dateKey = toDateString(item.scheduled_date);

    if (!dayMap[dateKey]) {
      dayMap[dateKey] = {
        date: dateKey,
        // Arrays: a slot can hold several dishes (Basic/Pro allow 3/7).
        breakfast: [],
        lunch: [],
        dinner: [],
        customMeals: [],
      };
    }

    const recipe = item.recipe_id
      ? {
          id: item.recipe_id,
          title: item.title,
          food_image: item.food_image || null,
          prepTime: item.prep_time || 0,
          cookTime: item.cook_time || 0,
          servings: item.servings,
          cuisine: item.cuisine || null,
          region: item.region || null,
          ingredients: [],
          instructions: item.instructions || [],
        }
      : null;

    const label = (item.meal_type || "").toLowerCase();
    if (label === "breakfast") {
      if (recipe) dayMap[dateKey].breakfast.push(recipe);
    } else if (label === "lunch") {
      if (recipe) dayMap[dateKey].lunch.push(recipe);
    } else if (label === "dinner") {
      if (recipe) dayMap[dateKey].dinner.push(recipe);
    } else {
      dayMap[dateKey].customMeals.push({ label: item.meal_type, recipe });
    }
  }

  return {
    id: group.group_id,
    userId: group.user_id,
    title: group.title,
    startDate: toDateString(group.start_date),
    endDate: toDateString(group.end_date),
    isActive: group.is_active,
    days: Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date)),
    createdAt: group.created_at,
    updatedAt: group.created_at,
  };
}

/**
 * Copies a plan to new dates. Without `newEndDate` it's the same length,
 * shifted to start on `newStartDate`. With a range, the plan's days repeat
 * in order to fill it (a 4-day plan reused over 2 weeks cycles 1-2-3-4-1-…),
 * or are cut off if the range is shorter.
 */
export async function reuseMealPlan(planId, userId, newStartDate, newEndDate = null) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const planResult = await client.query(
      `SELECT *
       FROM meal_plan_groups
       WHERE group_id = $1 AND user_id = $2
       FOR UPDATE`,
      [planId, userId],
    );

    if (planResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return null;
    }

    const sourcePlan = planResult.rows[0];

    const newPlanResult = await client.query(
      `INSERT INTO meal_plan_groups (user_id, title, start_date, end_date, use_pantry, is_active)
       VALUES (
         $1,
         $2,
         $3::date,
         COALESCE($8::date, $3::date + ($4::date - $5::date)),
         $6,
         $7
       )
       RETURNING *`,
      [
        sourcePlan.user_id,
        sourcePlan.title,
        newStartDate,
        sourcePlan.end_date,
        sourcePlan.start_date,
        sourcePlan.use_pantry || false,
        sourcePlan.is_active,
        newEndDate,
      ],
    );

    const newPlan = newPlanResult.rows[0];

    // Day i of the new range takes the source plan's day (i mod its length).
    await client.query(
      `INSERT INTO meal_plan_items (group_id, recipe_id, scheduled_date, meal_type, servings)
       SELECT $1, mpi.recipe_id, d::date, mpi.meal_type, mpi.servings
       FROM generate_series($2::date, $3::date, INTERVAL '1 day') AS d
       JOIN meal_plan_items mpi
         ON mpi.group_id = $4
        AND mpi.scheduled_date::date =
            $5::date + ((d::date - $2::date) % ($6::date - $5::date + 1))`,
      [
        newPlan.group_id,
        newStartDate,
        toDateString(newPlan.end_date),
        sourcePlan.group_id,
        toDateString(sourcePlan.start_date),
        toDateString(sourcePlan.end_date),
      ],
    );

    await client.query("COMMIT");
    return newPlan;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function updateMealPlan(planId, userId, payload) {
  const { title, startDate, endDate, usePantry, entries } = payload;
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const planResult = await client.query(
      `UPDATE meal_plan_groups
       SET title = $1,
           start_date = $2::date,
           end_date = $3::date,
           use_pantry = $4
       WHERE group_id = $5 AND user_id = $6
       RETURNING *`,
      [title, startDate, endDate, usePantry || false, planId, userId],
    );

    if (planResult.rows.length === 0) {
      await client.query("ROLLBACK");
      return null;
    }

    await client.query(`DELETE FROM meal_plan_items WHERE group_id = $1`, [
      planId,
    ]);

    for (const entry of entries) {
      await client.query(
        `INSERT INTO meal_plan_items (group_id, recipe_id, scheduled_date, meal_type, servings)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          planId,
          entry.recipe_id,
          entry.scheduled_date,
          entry.meal_type,
          entry.servings || 1,
        ],
      );
    }

    await client.query("COMMIT");
    return planResult.rows[0];
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

// POST /meal-plan/generate — build an editable draft from DB recipes (AI-assisted smart selection)
router.post("/generate", async (req, res) => {
  try {
    const userId = req.user.user_id;

    // Enforce the weekly AI meal plan limit
    const tier = await getUserTier(userId);
    const weeklyCheck = await checkWeeklyLimit(userId, tier, "ai_meal_plan", "ai_meal_plans_per_week");
    if (!weeklyCheck.allowed) {
      return res.status(403).json({
        error: `Weekly AI meal plan limit reached (${weeklyCheck.cap}/week). Upgrade for unlimited.`,
        limit_reached: true,
        limit: weeklyCheck.cap,
        used: weeklyCheck.used,
        feature: "ai_meal_plans_per_week",
      });
    }

    const { title, startDate, endDate, mealTypes, usePantry = false } = req.body;

    if (!title?.trim()) {
      return res.status(400).json({ error: "title is required." });
    }

    if (!isValidDateString(startDate) || !isValidDateString(endDate)) {
      return res
        .status(400)
        .json({ error: "startDate and endDate must use YYYY-MM-DD format." });
    }

    if (!Array.isArray(mealTypes) || mealTypes.length === 0) {
      return res.status(400).json({ error: "mealTypes are required." });
    }

    const generated = await generateMealPlanDraft({
      userId,
      startDate,
      endDate,
      mealTypes: mealTypes.map((type) => String(type).trim()).filter(Boolean),
      usePantry: Boolean(usePantry),
    });

    trackUsage(userId, "ai_meal_plan").catch(() => {});

    return res.json(generated);
  } catch (err) {
    console.error("POST /meal-plan/generate error:", err);
    return res.status(500).json({ error: "Failed to generate meal plan draft." });
  }
});

// GET /meal-plan — list all meal plan groups for the user
router.get("/", async (req, res) => {
  try {
    const groupsResult = await query(
      `SELECT * FROM meal_plan_groups
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [req.user.user_id],
    );

    if (groupsResult.rows.length === 0) {
      return res.json([]);
    }

    const groupIds = groupsResult.rows.map((g) => g.group_id);

    const itemsResult = await query(
      `SELECT mpi.*, r.title, r.food_image, r.cooking_time,
              r.cuisine, r.region, r.instructions
       FROM meal_plan_items mpi
       LEFT JOIN recipes r ON r.recipe_id = mpi.recipe_id
       WHERE mpi.group_id = ANY($1::uuid[])
       ORDER BY mpi.scheduled_date, mpi.meal_type`,
      [groupIds],
    );

    const itemsByGroup = {};
    for (const item of itemsResult.rows) {
      const gid = item.group_id;
      if (!itemsByGroup[gid]) itemsByGroup[gid] = [];
      itemsByGroup[gid].push(item);
    }

    const plans = groupsResult.rows.map((group) =>
      buildMealPlanResponse(group, itemsByGroup[group.group_id] || []),
    );

    res.json(plans);
  } catch (err) {
    console.error("GET /meal-plan error:", err);
    res.status(500).json({ error: "Failed to fetch meal plans." });
  }
});

// GET /meal-plan/:id — get a specific meal plan group with items
router.get("/:id", async (req, res) => {
  try {
    const groupResult = await query(
      `SELECT * FROM meal_plan_groups WHERE group_id = $1 AND user_id = $2`,
      [req.params.id, req.user.user_id],
    );

    if (groupResult.rows.length === 0) {
      return res.status(404).json({ error: "Meal plan not found." });
    }

    const group = groupResult.rows[0];

    const itemsResult = await query(
      `SELECT mpi.*, r.title, r.food_image, r.cooking_time,
              r.cuisine, r.region, r.instructions
       FROM meal_plan_items mpi
       LEFT JOIN recipes r ON r.recipe_id = mpi.recipe_id
       WHERE mpi.group_id = $1
       ORDER BY mpi.scheduled_date, mpi.meal_type`,
      [group.group_id],
    );

    res.json(buildMealPlanResponse(group, itemsResult.rows));
  } catch (err) {
    console.error("GET /meal-plan/:id error:", err);
    res.status(500).json({ error: "Failed to fetch meal plan." });
  }
});

// POST /meal-plan/deactivate — no active plan (Schedule shows nothing and
// no meal reminders are sent).
router.post("/deactivate", async (req, res) => {
  try {
    await query(`UPDATE meal_plan_groups SET is_active = FALSE WHERE user_id = $1`, [req.user.user_id]);
    res.json({ ok: true });
  } catch (err) {
    console.error("POST /meal-plan/deactivate error:", err);
    res.status(500).json({ error: "Failed to deactivate the meal plan." });
  }
});

// POST /meal-plan/:id/activate — make this the user's one active plan. The
// app keeps the active plan's id on the phone too; this is what other
// devices, GET /meals/plan and meal reminders go by.
router.post("/:id/activate", async (req, res) => {
  try {
    const result = await query(
      `UPDATE meal_plan_groups SET is_active = (group_id = $1::uuid)
       WHERE user_id = $2
         AND EXISTS (SELECT 1 FROM meal_plan_groups WHERE group_id = $1::uuid AND user_id = $2)
       RETURNING group_id, is_active`,
      [req.params.id, req.user.user_id],
    );
    if (!result.rows.some((r) => r.is_active)) {
      return res.status(404).json({ error: "Meal plan not found." });
    }
    res.json({ ok: true, activeId: req.params.id });
  } catch (err) {
    console.error("POST /meal-plan/:id/activate error:", err);
    res.status(500).json({ error: "Failed to activate the meal plan." });
  }
});

// POST /meal-plan/:id/reuse — duplicate a meal plan at a new start date
router.post("/:id/reuse", async (req, res) => {
  try {
    const { new_start_date: newStartDate, new_end_date: newEndDate = null } = req.body;

    if (!newStartDate) {
      return res.status(400).json({ error: "new_start_date is required." });
    }

    if (!isValidDateString(newStartDate) || (newEndDate && !isValidDateString(newEndDate))) {
      return res
        .status(400)
        .json({ error: "new_start_date and new_end_date must use YYYY-MM-DD format." });
    }

    if (newEndDate) {
      const days = Math.round((Date.parse(newEndDate) - Date.parse(newStartDate)) / 86400000) + 1;
      if (days < 1) return res.status(400).json({ error: "The end date must be on or after the start date." });
      if (days > 90) return res.status(400).json({ error: "Reuse a plan for up to 90 days at a time." });
    }

    // ── Subscription limit: dishes per meal slot ───────────────────────────
    // Reuse copies every slot as it is, so a plan made on a higher plan
    // (e.g. 3 dishes per slot on Basic) can't be copied past the current one.
    const slotCap = getLimits(await getUserTier(req.user.user_id)).meal_slot_dishes;
    if (slotCap !== Infinity) {
      const fullest = await query(
        `SELECT COALESCE(MAX(n), 0)::int AS most
         FROM (
           SELECT COUNT(*) AS n
           FROM meal_plan_items mpi
           JOIN meal_plan_groups mpg ON mpg.group_id = mpi.group_id
           WHERE mpi.group_id = $1 AND mpg.user_id = $2
           GROUP BY mpi.scheduled_date, LOWER(mpi.meal_type)
         ) slots`,
        [req.params.id, req.user.user_id],
      );
      const most = fullest.rows[0]?.most ?? 0;
      if (most > slotCap) {
        return res.status(403).json({
          error: `This plan has up to ${most} dishes in a meal slot, and your plan allows ${slotCap}. Edit it to ${slotCap} per slot to reuse it. Upgrade for more.`,
          limit_reached: true,
          limit: slotCap,
          used: most,
          feature: "meal_slot_dishes",
        });
      }
    }
    // ─────────────────────────────────────────────────────────────────────

    const newPlan = await reuseMealPlan(
      req.params.id,
      req.user.user_id,
      newStartDate,
      newEndDate || null,
    );

    if (!newPlan) {
      return res.status(404).json({ error: "Meal plan not found." });
    }

    const itemsResult = await query(
      `SELECT mpi.*, r.title, r.food_image, r.cooking_time,
              r.cuisine, r.region, r.instructions
       FROM meal_plan_items mpi
       LEFT JOIN recipes r ON r.recipe_id = mpi.recipe_id
       WHERE mpi.group_id = $1
       ORDER BY mpi.scheduled_date, mpi.meal_type`,
      [newPlan.group_id],
    );

    res.status(201).json(buildMealPlanResponse(newPlan, itemsResult.rows));
  } catch (err) {
    console.error("POST /meal-plan/:id/reuse error:", err);
    res.status(500).json({ error: "Failed to reuse meal plan." });
  }
});

// PUT /meal-plan/:id — replace a meal plan group + items
router.put("/:id", async (req, res) => {
  try {
    const { title, startDate, endDate, usePantry, entries } = req.body;

    if (!title?.trim()) {
      return res.status(400).json({ error: "title is required." });
    }

    if (!isValidDateString(startDate) || !isValidDateString(endDate)) {
      return res
        .status(400)
        .json({ error: "startDate and endDate must use YYYY-MM-DD format." });
    }

    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: "entries are required." });
    }

    // ── Subscription limit: dishes per meal slot ───────────────────────────
    const tier = await getUserTier(req.user.user_id);
    const limits = getLimits(tier);
    const slotCap = limits.meal_slot_dishes;
    if (slotCap !== Infinity) {
      const slotCounts = {};
      for (const e of entries) {
        const key = `${e.scheduled_date}|${(e.meal_type || "").toLowerCase()}`;
        slotCounts[key] = (slotCounts[key] || 0) + 1;
      }
      const overLimit = Object.entries(slotCounts).find(([, count]) => count > slotCap);
      if (overLimit) {
        return res.status(403).json({
          error: `Your plan allows ${slotCap} dish${slotCap === 1 ? "" : "es"} per meal slot. Upgrade for more.`,
          limit_reached: true,
          limit: slotCap,
          feature: "meal_slot_dishes",
        });
      }
    }
    // ─────────────────────────────────────────────────────────────────────

    const updatedPlan = await updateMealPlan(req.params.id, req.user.user_id, {
      title: title.trim(),
      startDate,
      endDate,
      usePantry,
      entries,
    });

    if (!updatedPlan) {
      return res.status(404).json({ error: "Meal plan not found." });
    }

    const itemsResult = await query(
      `SELECT mpi.*, r.title, r.food_image, r.cooking_time,
              r.cuisine, r.region, r.instructions
       FROM meal_plan_items mpi
       LEFT JOIN recipes r ON r.recipe_id = mpi.recipe_id
       WHERE mpi.group_id = $1
       ORDER BY mpi.scheduled_date, mpi.meal_type`,
      [updatedPlan.group_id],
    );

    res.json(buildMealPlanResponse(updatedPlan, itemsResult.rows));
  } catch (err) {
    console.error("PUT /meal-plan/:id error:", err);
    res.status(500).json({ error: "Failed to update meal plan." });
  }
});

// POST /meal-plan/:id/items — add dishes to an existing plan without touching
// what's already in it (Browse recipes → "Add to current plan").
// Body: { entries: [{ recipe_id, scheduled_date: "YYYY-MM-DD", meal_type, servings? }] }
router.post("/:id/items", async (req, res) => {
  try {
    const userId = req.user.user_id;
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
    if (entries.length === 0) {
      return res.status(400).json({ error: "entries are required." });
    }

    const planResult = await query(
      `SELECT * FROM meal_plan_groups WHERE group_id = $1 AND user_id = $2`,
      [req.params.id, userId],
    );
    const plan = planResult.rows[0];
    if (!plan) return res.status(404).json({ error: "Meal plan not found." });

    const start = toDateString(plan.start_date);
    const end = toDateString(plan.end_date);
    for (const e of entries) {
      if (!e?.recipe_id || !String(e.meal_type || "").trim() || !isValidDateString(e.scheduled_date)) {
        return res.status(400).json({ error: "Each entry needs recipe_id, scheduled_date and meal_type." });
      }
      if (e.scheduled_date < start || e.scheduled_date > end) {
        return res.status(400).json({ error: "That day isn't part of this meal plan." });
      }
    }

    // ── Subscription limit: dishes per meal slot (existing + new) ──────────
    const tier = await getUserTier(userId);
    const slotCap = getLimits(tier).meal_slot_dishes;
    if (slotCap !== Infinity) {
      const existing = await query(
        `SELECT scheduled_date, LOWER(meal_type) AS meal_type, COUNT(*)::int AS n
         FROM meal_plan_items WHERE group_id = $1
         GROUP BY scheduled_date, LOWER(meal_type)`,
        [plan.group_id],
      );
      const counts = {};
      for (const row of existing.rows) {
        counts[`${toDateString(row.scheduled_date)}|${row.meal_type}`] = row.n;
      }
      for (const e of entries) {
        const key = `${e.scheduled_date}|${String(e.meal_type).toLowerCase()}`;
        counts[key] = (counts[key] || 0) + 1;
        if (counts[key] > slotCap) {
          return res.status(403).json({
            error: `Your plan allows ${slotCap} dish${slotCap === 1 ? "" : "es"} per meal slot. Upgrade for more.`,
            limit_reached: true,
            limit: slotCap,
            feature: "meal_slot_dishes",
          });
        }
      }
    }
    // ─────────────────────────────────────────────────────────────────────

    for (const e of entries) {
      await query(
        `INSERT INTO meal_plan_items (group_id, recipe_id, scheduled_date, meal_type, servings)
         VALUES ($1, $2, $3, $4, $5)`,
        [plan.group_id, e.recipe_id, e.scheduled_date, String(e.meal_type).trim(), e.servings || 1],
      );
    }

    const itemsResult = await query(
      `SELECT mpi.*, r.title, r.food_image, r.cooking_time,
              r.cuisine, r.region, r.instructions
       FROM meal_plan_items mpi
       LEFT JOIN recipes r ON r.recipe_id = mpi.recipe_id
       WHERE mpi.group_id = $1
       ORDER BY mpi.scheduled_date, mpi.meal_type`,
      [plan.group_id],
    );
    res.json(buildMealPlanResponse(plan, itemsResult.rows));
  } catch (err) {
    console.error("POST /meal-plan/:id/items error:", err);
    res.status(500).json({ error: "Failed to add dishes to the meal plan." });
  }
});

// POST /meal-plan/:id/items/remove — remove ONE dish from a day's meal slot
// (leaves the rest of the plan untouched).
// Body: { scheduled_date: "YYYY-MM-DD", meal_type, recipe_id }
router.post("/:id/items/remove", async (req, res) => {
  try {
    const { scheduled_date, meal_type, recipe_id } = req.body || {};
    if (!isValidDateString(scheduled_date) || !recipe_id || !String(meal_type || "").trim()) {
      return res.status(400).json({ error: "scheduled_date, meal_type and recipe_id are required." });
    }
    const plan = await query(
      `SELECT group_id FROM meal_plan_groups WHERE group_id = $1 AND user_id = $2`,
      [req.params.id, req.user.user_id],
    );
    if (plan.rowCount === 0) return res.status(404).json({ error: "Meal plan not found." });

    const removed = await query(
      `DELETE FROM meal_plan_items
       WHERE meal_item_id = (
         SELECT meal_item_id FROM meal_plan_items
         WHERE group_id = $1
           AND scheduled_date = $2::date
           AND LOWER(meal_type) = LOWER($3)
           AND recipe_id::text = $4::text
         ORDER BY created_at DESC
         LIMIT 1
       )
       RETURNING meal_item_id`,
      [req.params.id, scheduled_date, String(meal_type).trim(), String(recipe_id)],
    );
    if (removed.rowCount === 0) return res.status(404).json({ error: "That dish isn't in this plan anymore." });
    res.json({ removed: removed.rows[0].meal_item_id });
  } catch (err) {
    console.error("POST /meal-plan/:id/items/remove error:", err);
    res.status(500).json({ error: "Failed to remove the dish." });
  }
});

// DELETE /meal-plan/:id — delete a meal plan group (items cascade)
router.delete("/:id", async (req, res) => {
  try {
    const result = await query(
      `DELETE FROM meal_plan_groups WHERE group_id = $1 AND user_id = $2 RETURNING group_id`,
      [req.params.id, req.user.user_id],
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Meal plan not found." });
    }

    res.json({ deleted: result.rows[0].group_id });
  } catch (err) {
    console.error("DELETE /meal-plan/:id error:", err);
    res.status(500).json({ error: "Failed to delete meal plan." });
  }
});


export default router;
