import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import { idempotent } from "../utils/idempotency.js";
import { getUserTier, getLimits } from "../utils/subscriptionLimits.js";
import { getFoodWords, validateIngredientName } from "../utils/foodNames.js";
import { validateQuantityForUnit } from "../utils/units.js";

const router = Router();

// All pantry routes require authentication
router.use(authMiddleware);

// GET /pantry — list all pantry items for the authenticated user
router.get("/", async (req, res) => {
  try {
    const result = await query(
      `SELECT
        up.pantry_id,
        i.name_en AS ingredient_name,
        i.category,
        up.quantity,
        up.unit,
        up.expiry_date,
        up.purchase_date,
        up.notes,
        up.created_at
      FROM user_pantry up
      JOIN ingredients i ON i.ingredient_id = up.ingredient_id
      WHERE up.user_id = $1
      ORDER BY up.created_at DESC`,
      [req.user.user_id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error("GET /pantry error:", err);
    res.status(500).json({ error: "Failed to fetch pantry items." });
  }
});

// GET /pantry/food-words — the food vocabulary the app uses to check an
// ingredient name as it's typed (same list POST /pantry checks against).
router.get("/food-words", async (req, res) => {
  const words = await getFoodWords();
  if (!words) {
    return res.status(503).json({ error: "Food list is unavailable right now." });
  }
  res.json({ words: [...words].sort() });
});

// DB-allowed values — must match the ingredients.category CHECK constraint.
// "poultry" and "pasta" were added as their own categories (previously the
// constraint didn't allow them, so the app silently collapsed Poultry into
// Meat and Pasta into Grain, which is why those items showed the wrong icon).
const VALID_CATEGORIES = new Set([
  "meat", "poultry", "vegetable", "fruit", "grain", "pasta", "dairy",
  "condiments", "spices", "herbs", "seafood", "legumes", "nuts",
  "baking", "oils", "sweeteners", "beverages", "other",
]);
// Maps the mobile app's display labels (PANTRY_CATEGORIES / GROCERY_CATEGORIES
// in constants/groceryCategories.tsx) → DB category values, plus legacy variants.
const CATEGORY_MAP = {
  vegetables: "vegetable",
  fruits: "fruit",
  seafoods: "seafood",
  "bread & grains": "grain",
  "condiments and sauces": "condiments",
};
function normalizeCategory(raw) {
  const lower = (raw || "").toLowerCase().trim();
  if (CATEGORY_MAP[lower]) return CATEGORY_MAP[lower];
  if (VALID_CATEGORIES.has(lower)) return lower;
  return "other";
}

// POST /pantry — add or update a pantry item
router.post("/", idempotent("pantry"), async (req, res) => {
  try {
    const { name, category, quantity, unit, expiryDate, notes } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: "Ingredient name is required." });
    }

    // One clean, real food name per item — no commas/lists, foul words,
    // symbols or gibberish (the app checks too, but can be bypassed).
    const nameError = validateIngredientName(name, await getFoodWords());
    if (nameError) {
      return res.status(400).json({ error: nameError, field: "name" });
    }

    const quantityError = validateQuantityForUnit(quantity, unit);
    if (quantityError) {
      return res.status(400).json({ error: quantityError });
    }

    // ── Subscription limit: pantry item count ──────────────────────────────
    const tier = await getUserTier(req.user.user_id);
    const limits = getLimits(tier);
    if (limits.pantry_items !== Infinity) {
      const countResult = await query(
        `SELECT COUNT(*) AS count FROM user_pantry WHERE user_id = $1`,
        [req.user.user_id],
      );
      const currentCount = parseInt(countResult.rows[0]?.count || "0");
      if (currentCount >= limits.pantry_items) {
        return res.status(403).json({
          error: `Pantry limit reached (${limits.pantry_items} items). Upgrade to add more.`,
          limit_reached: true,
          limit: limits.pantry_items,
          feature: "pantry_items",
        });
      }
    }
    // ──────────────────────────────────────────────────────────────────────

    // 1. Find ingredient by name (case-insensitive)
    let ingredientResult = await query(
      `SELECT ingredient_id, category FROM ingredients WHERE LOWER(name_en) = LOWER($1)`,
      [name.trim()]
    );

    let ingredientId;

    if (ingredientResult.rows.length === 0) {
      // 2. Insert new ingredient
      const insertIngredient = await query(
        `INSERT INTO ingredients (ingredient_id, name_en, category)
         VALUES (gen_random_uuid(), $1, $2)
         RETURNING ingredient_id`,
        [name.trim(), normalizeCategory(category)]
      );
      ingredientId = insertIngredient.rows[0].ingredient_id;
    } else {
      const existing = ingredientResult.rows[0];
      ingredientId = existing.ingredient_id;
      // Seeded ingredient categories are unreliable — bulk-imported from
      // recipe data with defaults that don't reflect reality (e.g. "onion"
      // and "garlic" were seeded as "other", "sibuyas"/"bawang" as "meat").
      // There's no trustworthy baseline to protect, so when the user
      // explicitly picks a category, always adopt it rather than silently
      // keeping stale seed data and showing the wrong icon.
      const normalized = normalizeCategory(category);
      if (category && normalized !== existing.category) {
        await query(
          `UPDATE ingredients SET category = $1 WHERE ingredient_id = $2`,
          [normalized, ingredientId]
        );
      }
    }

    // 3. Insert a new pantry row — each addition gets its own pantry_id.
    //    Duplicates (same ingredient name) are fully supported; every row
    //    is independently addressable by its pantry_id.
    const upsertResult = await query(
      `INSERT INTO user_pantry (pantry_id, user_id, ingredient_id, quantity, unit, expiry_date, notes)
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6)
       RETURNING pantry_id, created_at`,
      [
        req.user.user_id,
        ingredientId,
        quantity || null,
        unit || null,
        expiryDate || null,
        notes || null,
      ]
    );

    const pantryRow = upsertResult.rows[0];

    // 4. Return joined result
    const joined = await query(
      `SELECT
        up.pantry_id,
        i.name_en AS ingredient_name,
        i.category,
        up.quantity,
        up.unit,
        up.expiry_date,
        up.purchase_date,
        up.notes,
        up.created_at
      FROM user_pantry up
      JOIN ingredients i ON i.ingredient_id = up.ingredient_id
      WHERE up.pantry_id = $1`,
      [pantryRow.pantry_id]
    );

    res.status(201).json(joined.rows[0]);
  } catch (err) {
    console.error("POST /pantry error:", err);
    res.status(500).json({ error: "Failed to add pantry item." });
  }
});

// PUT /pantry/:pantryId — edit a pantry item's quantity, unit, best before
// date, or category in place (instead of deleting and re-adding it).
router.put("/:pantryId", async (req, res) => {
  try {
    const { pantryId } = req.params;
    const { name, category, quantity, unit, expiryDate, notes } = req.body;

    const quantityError = validateQuantityForUnit(quantity, unit);
    if (quantityError) {
      return res.status(400).json({ error: quantityError });
    }

    const existing = await query(
      `SELECT up.ingredient_id, i.category, i.name_en
       FROM user_pantry up
       JOIN ingredients i ON i.ingredient_id = up.ingredient_id
       WHERE up.pantry_id = $1 AND up.user_id = $2`,
      [pantryId, req.user.user_id]
    );
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: "Pantry item not found." });
    }

    // Renaming (fixing a typo): same name rules and catalog lookup as POST,
    // then point this pantry row at that ingredient.
    const newName = typeof name === "string" ? name.trim() : "";
    if (typeof name === "string" && newName.toLowerCase() !== String(existing.rows[0].name_en ?? "").toLowerCase()) {
      const nameError = validateIngredientName(newName, await getFoodWords());
      if (nameError) {
        return res.status(400).json({ error: nameError, field: "name" });
      }
      const found = await query(
        `SELECT ingredient_id, category FROM ingredients WHERE LOWER(name_en) = LOWER($1)`,
        [newName]
      );
      const target = found.rows[0] ?? (await query(
        `INSERT INTO ingredients (ingredient_id, name_en, category)
         VALUES (gen_random_uuid(), $1, $2)
         RETURNING ingredient_id, category`,
        [newName, normalizeCategory(category || existing.rows[0].category)]
      )).rows[0];
      await query(
        `UPDATE user_pantry SET ingredient_id = $1 WHERE pantry_id = $2 AND user_id = $3`,
        [target.ingredient_id, pantryId, req.user.user_id]
      );
      existing.rows[0].ingredient_id = target.ingredient_id;
      existing.rows[0].category = target.category;
    }

    // Same rule as POST: an explicitly picked category replaces the
    // (unreliable) seeded one.
    const normalized = normalizeCategory(category);
    if (category && normalized !== existing.rows[0].category) {
      await query(
        `UPDATE ingredients SET category = $1 WHERE ingredient_id = $2`,
        [normalized, existing.rows[0].ingredient_id]
      );
    }

    await query(
      `UPDATE user_pantry
       SET quantity = $1, unit = $2, expiry_date = $3, notes = COALESCE($4, notes)
       WHERE pantry_id = $5 AND user_id = $6`,
      [
        quantity || null,
        quantity ? unit || null : null,
        expiryDate || null,
        notes ?? null,
        pantryId,
        req.user.user_id,
      ]
    );

    const joined = await query(
      `SELECT
        up.pantry_id,
        i.name_en AS ingredient_name,
        i.category,
        up.quantity,
        up.unit,
        up.expiry_date,
        up.purchase_date,
        up.notes,
        up.created_at
      FROM user_pantry up
      JOIN ingredients i ON i.ingredient_id = up.ingredient_id
      WHERE up.pantry_id = $1`,
      [pantryId]
    );

    res.json(joined.rows[0]);
  } catch (err) {
    console.error("PUT /pantry error:", err);
    res.status(500).json({ error: "Failed to update pantry item." });
  }
});

// DELETE /pantry/:pantryId — remove a pantry item
router.delete("/:pantryId", async (req, res) => {
  try {
    const { pantryId } = req.params;

    const result = await query(
      `DELETE FROM user_pantry WHERE pantry_id = $1 AND user_id = $2 RETURNING pantry_id`,
      [pantryId, req.user.user_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Pantry item not found." });
    }

    res.json({ message: "Item removed.", pantry_id: pantryId });
  } catch (err) {
    console.error("DELETE /pantry error:", err);
    res.status(500).json({ error: "Failed to delete pantry item." });
  }
});

export default router;
