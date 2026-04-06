import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";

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
