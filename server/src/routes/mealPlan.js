import { Router } from "express";
import pool, { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import {
  getUserTier,
  getLimits,
  checkMonthlyLimit,
  trackUsage,
} from "../utils/subscriptionLimits.js";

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
  const variants = new Set([normalized]);

  for (const group of INGREDIENT_SYNONYM_GROUPS) {
    const normalizedGroup = group.map(normalizeIngredientText);
    if (normalizedGroup.includes(normalized)) {
      normalizedGroup.forEach((item) => variants.add(item));
    }
  }

  return Array.from(variants);
}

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

function normalizeMealType(type) {
  const lower = String(type || "").toLowerCase();
  if (lower.includes("breakfast") || lower.includes("morning")) return "breakfast";
  if (lower.includes("lunch") || lower.includes("noon")) return "lunch";
  if (lower.includes("dinner") || lower.includes("evening")) return "dinner";
  if (
    lower.includes("snack") ||
    lower.includes("dessert") ||
    lower.includes("drink") ||
    lower.includes("merienda")
  ) {
    return "snack";
  }
  return lower;
}

function recipeSupportsMealType(recipe, requestedMealType) {
  const requested = normalizeMealType(requestedMealType);
  const mealTags = Array.isArray(recipe.meal_type)
    ? recipe.meal_type.map((tag) => normalizeMealType(tag))
    : [];
  const courseTags = Array.isArray(recipe.course_type)
    ? recipe.course_type.map((tag) => normalizeMealType(tag))
    : [];
  const allTags = [...mealTags, ...courseTags];

  if (allTags.includes(requested)) return true;

  if (requested === "snack") {
    return allTags.some((tag) =>
      ["snack", "dessert", "drink", "merienda"].includes(tag),
    );
  }

  return false;
}

function getRecipeIngredients(recipe) {
  if (!Array.isArray(recipe.ingredients)) return [];

  return recipe.ingredients
    .map((ingredient) => {
      if (typeof ingredient === "string") return ingredient;
      if (ingredient && typeof ingredient === "object") {
        return ingredient.name || ingredient.ingredient || "";
      }
      return "";
    })
    .map((name) => String(name || "").trim())
    .filter(Boolean);
}

function getRecipeTotalMinutes(recipe) {
  const cookingTime = String(recipe.cooking_time || "");
  const match = cookingTime.match(/(\d+)/);
  return match ? Number(match[1]) : 30;
}

function scoreRecipeForSlot({
  recipe,
  pantryNames,
  requestedMealType,
  globallyUsedRecipeIds,
  dailyUsedRecipeIds,
}) {
  const ingredients = getRecipeIngredients(recipe);
  const pantryMatchCount = pantryNames.length
    ? ingredients.filter((ingredient) =>
        ingredientMatchesPantry(ingredient, pantryNames),
      ).length
    : 0;
  const missingCount = Math.max(ingredients.length - pantryMatchCount, 0);
  const exactMealTypeMatch = recipeSupportsMealType(recipe, requestedMealType);
  const totalMinutes = getRecipeTotalMinutes(recipe);

  let score = 0;
  score += exactMealTypeMatch ? 25 : 5;
  score += pantryMatchCount * 8;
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
    `SELECT recipe_id, title, food_image, cooking_time, ingredients, meal_type, course_type
     FROM recipes
     ORDER BY title ASC`,
  );

  const pantryNames = usePantry
    ? (
        await query(
          `SELECT i.name_en
           FROM user_pantry up
           JOIN ingredients i ON i.ingredient_id = up.ingredient_id
           WHERE up.user_id = $1`,
          [userId],
        )
      ).rows
        .map((row) => row.name_en)
        .filter(Boolean)
    : [];

  const userProfileResult = await query(
    `SELECT COALESCE(allergens, ARRAY[]::TEXT[]) AS allergens,
            COALESCE(dietary_restrictions, ARRAY[]::TEXT[]) AS dietary_restrictions
     FROM users WHERE user_id = $1`,
    [userId],
  );
  const userAllergens = userProfileResult.rows[0]?.allergens ?? [];

  const allRecipes = recipesResult.rows;
  const recipes = userAllergens.length > 0
    ? allRecipes.filter((recipe) => {
        const recipeIngredients = getRecipeIngredients(recipe);
        return !userAllergens.some((allergen) =>
          ingredientMatchesPantry(allergen, recipeIngredients),
        );
      })
    : allRecipes;
  const entries = [];
  const globallyUsedRecipeIds = new Set();
  const currentDate = new Date(`${startDate}T00:00:00`);
  const lastDate = new Date(`${endDate}T00:00:00`);

  while (currentDate <= lastDate) {
    const dateKey = toDateString(currentDate);
    const dailyUsedRecipeIds = new Set();

    for (const mealType of mealTypes) {
      const preferredCandidates = recipes.filter((recipe) =>
        recipeSupportsMealType(recipe, mealType),
      );
      const candidatePool =
        preferredCandidates.length > 0 ? preferredCandidates : recipes;

      const rankedCandidates = candidatePool
        .map((recipe) => ({
          recipe,
          ...scoreRecipeForSlot({
            recipe,
            pantryNames,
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
        breakfast: null,
        lunch: null,
        dinner: null,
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
          ingredients: item.ingredients || [],
          instructions: item.instructions || [],
        }
      : null;

    const label = (item.meal_type || "").toLowerCase();
    if (label === "breakfast") {
      dayMap[dateKey].breakfast = recipe;
    } else if (label === "lunch") {
      dayMap[dateKey].lunch = recipe;
    } else if (label === "dinner") {
      dayMap[dateKey].dinner = recipe;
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

export async function reuseMealPlan(planId, userId, newStartDate) {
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
         $3::date + ($4::date - $5::date),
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
      ],
    );

    const newPlan = newPlanResult.rows[0];

    await client.query(
      `INSERT INTO meal_plan_items (group_id, recipe_id, scheduled_date, meal_type, servings)
       SELECT
         $1,
         recipe_id,
         $2::date + (scheduled_date::date - $3::date),
         meal_type,
         servings
       FROM meal_plan_items
       WHERE group_id = $4`,
      [newPlan.group_id, newStartDate, sourcePlan.start_date, sourcePlan.group_id],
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

// POST /meal-plan/generate — build an editable draft from DB recipes
router.post("/generate", async (req, res) => {
  try {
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
      userId: req.user.user_id,
      startDate,
      endDate,
      mealTypes: mealTypes.map((type) => String(type).trim()).filter(Boolean),
      usePantry: Boolean(usePantry),
    });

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
              r.cuisine, r.region, r.ingredients, r.instructions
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
              r.cuisine, r.region, r.ingredients, r.instructions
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

// POST /meal-plan/:id/reuse — duplicate a meal plan at a new start date
router.post("/:id/reuse", async (req, res) => {
  try {
    const { new_start_date: newStartDate } = req.body;

    if (!newStartDate) {
      return res.status(400).json({ error: "new_start_date is required." });
    }

    if (!isValidDateString(newStartDate)) {
      return res
        .status(400)
        .json({ error: "new_start_date must use YYYY-MM-DD format." });
    }

    const newPlan = await reuseMealPlan(
      req.params.id,
      req.user.user_id,
      newStartDate,
    );

    if (!newPlan) {
      return res.status(404).json({ error: "Meal plan not found." });
    }

    const itemsResult = await query(
      `SELECT mpi.*, r.title, r.food_image, r.cooking_time,
              r.cuisine, r.region, r.ingredients, r.instructions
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
          error: `Free accounts can only assign ${slotCap} dish per meal slot. Upgrade for more.`,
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
              r.cuisine, r.region, r.ingredients, r.instructions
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

/**
 * POST /meal-plan/generate
 * AI-based meal plan generation — enforces 3/month limit for free tier.
 * The actual AI generation logic can be added here when the feature is built.
 */
router.post("/generate", async (req, res) => {
  try {
    // ── Subscription limit: AI meal plans per month ────────────────────────
    const tier = await getUserTier(req.user.user_id);
    const monthlyCheck = await checkMonthlyLimit(
      req.user.user_id,
      tier,
      "ai_meal_plan",
      "ai_meal_plans_per_month",
    );
    if (!monthlyCheck.allowed) {
      return res.status(403).json({
        error: `Monthly AI meal plan limit reached (${monthlyCheck.cap}/month). Upgrade for unlimited.`,
        limit_reached: true,
        limit: monthlyCheck.cap,
        used: monthlyCheck.used,
        feature: "ai_meal_plans_per_month",
      });
    }
    // ──────────────────────────────────────────────────────────────────────

    // TODO: implement AI meal plan generation logic here
    // For now, track the usage and return a placeholder
    trackUsage(req.user.user_id, "ai_meal_plan").catch(() => {});

    return res.status(501).json({ error: "AI meal plan generation coming soon." });
  } catch (err) {
    console.error("POST /meal-plan/generate error:", err);
    return res.status(500).json({ error: "Failed to generate meal plan." });
  }
});

export default router;
