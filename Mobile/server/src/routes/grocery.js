import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import { idempotent } from "../utils/idempotency.js";
import { getLimits, getUserTier } from "../utils/subscriptionLimits.js";
import { validateQuantityForUnit } from "../utils/units.js";
import { canonicalIngredientAliases, findCanonicalIngredientMatch } from "../utils/recipeIngredients.js";

const router = Router();
router.use(authMiddleware);

// GET /grocery — list all grocery items for the authenticated user
router.get("/", async (req, res) => {
  try {
    const result = await query(
      `SELECT
        gl.grocery_item_id,
        i.name_en   AS ingredient_name,
        i.category,
        gl.quantity,
        gl.unit,
        gl.estimated_cost,
        gl.is_purchased,
        gl.purchased_at,
        gl.actual_cost,
        gl.notes,
        gl.priority,
        gl.created_at
      FROM grocery_lists gl
      JOIN ingredients i ON i.ingredient_id = gl.ingredient_id
      WHERE gl.user_id = $1
      ORDER BY gl.created_at DESC`,
      [req.user.user_id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error("GET /grocery error:", err);
    res.status(500).json({ error: "Failed to fetch grocery list." });
  }
});

/**
 * Catalog ingredient for a grocery item name: reuses a safely equivalent
 * one (e.g. bawang/garlic) or creates it. Grocery rows remain independent;
 * distinct products such as fish/fish sauce never share an ingredient
 * identity.
 */
async function findOrCreateGroceryIngredient(name) {
  const aliases = canonicalIngredientAliases(name);
  const ingredientResult = await query(
    `SELECT ingredient_id, name_en FROM ingredients
     WHERE LOWER(REGEXP_REPLACE(name_en, '\\s*\\([^)]*\\)', '', 'g')) = ANY($1::text[])`,
    [aliases]
  );
  const existing = findCanonicalIngredientMatch(
    ingredientResult.rows.map((row) => ({ id: row.ingredient_id, name: row.name_en })),
    name,
  );
  if (existing) return existing.id;
  const inserted = await query(
    `INSERT INTO ingredients (ingredient_id, name_en, category)
     VALUES (gen_random_uuid(), $1, 'other')
     RETURNING ingredient_id`,
    [name.trim()]
  );
  return inserted.rows[0].ingredient_id;
}

// POST /grocery — add item to grocery list
// Each addition always creates a new row with a unique grocery_item_id.
// Duplicate ingredient names are fully supported — two "Soy" entries get
// two distinct grocery_item_ids so React keys and checkbox state stay independent.
router.post("/", idempotent("grocery"), async (req, res) => {
  try {
    const { name, quantity, unit, estimated_cost, notes, priority } = req.body;

    if (!name?.trim()) {
      return res.status(400).json({ error: "Ingredient name is required." });
    }

    const quantityError = validateQuantityForUnit(quantity, unit);
    if (quantityError) {
      return res.status(400).json({ error: quantityError });
    }

    // Plan limit: grocery items (Freemium 50, Basic and Pro unlimited).
    const itemCap = getLimits(await getUserTier(req.user.user_id)).grocery_items;
    if (itemCap !== Infinity) {
      const counted = await query(`SELECT COUNT(*)::int AS n FROM grocery_lists WHERE user_id = $1`, [req.user.user_id]);
      const used = counted.rows[0]?.n ?? 0;
      if (used >= itemCap) {
        return res.status(403).json({
          error: `Your plan allows ${itemCap} grocery items. Remove some or upgrade for unlimited.`,
          limit_reached: true,
          limit: itemCap,
          used,
          feature: "grocery_items",
        });
      }
    }

    // 1. Reuse a safely equivalent catalog ingredient (e.g. bawang/garlic).
    const ingredientId = await findOrCreateGroceryIngredient(name);

    // 2. Always insert a new grocery row — never update an existing one.
    //    This guarantees every item gets its own unique grocery_item_id,
    //    making duplicate names safe for both React rendering and state management.
    const inserted = await query(
      `INSERT INTO grocery_lists
         (grocery_item_id, user_id, ingredient_id, quantity, unit, estimated_cost, notes, priority)
       VALUES
         (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)
       RETURNING grocery_item_id`,
      [req.user.user_id, ingredientId, quantity || null, unit || null, estimated_cost || null, notes || null, priority ?? 1]
    );

    const upsert = { rows: [{ grocery_item_id: inserted.rows[0].grocery_item_id }] };

    // 3. Return the full joined row
    const joined = await query(
      `SELECT
        gl.grocery_item_id,
        i.name_en AS ingredient_name,
        i.category,
        gl.quantity,
        gl.unit,
        gl.estimated_cost,
        gl.is_purchased,
        gl.notes,
        gl.priority,
        gl.created_at
      FROM grocery_lists gl
      JOIN ingredients i ON i.ingredient_id = gl.ingredient_id
      WHERE gl.grocery_item_id = $1`,
      [upsert.rows[0].grocery_item_id]
    );

    res.status(201).json(joined.rows[0]);
  } catch (err) {
    console.error("POST /grocery error:", err);
    res.status(500).json({ error: "Failed to add grocery item.", _debug: err.message });
  }
});

// DELETE /grocery/:id — remove a grocery item
router.delete("/:id", async (req, res) => {
  try {
    const result = await query(
      `DELETE FROM grocery_lists
       WHERE grocery_item_id = $1 AND user_id = $2
       RETURNING grocery_item_id`,
      [req.params.id, req.user.user_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Grocery item not found." });
    }

    res.json({ message: "Item removed.", grocery_item_id: req.params.id });
  } catch (err) {
    console.error("DELETE /grocery error:", err);
    res.status(500).json({ error: "Failed to delete grocery item." });
  }
});

// PATCH /grocery/:id — edit a grocery item's quantity/unit/notes
// (the item name is shared reference data on the `ingredients` table, so it
// isn't editable here — add a new item instead if the ingredient is wrong)
router.patch("/:id", async (req, res) => {
  try {
    const { name, quantity, unit, notes } = req.body;

    const quantityError = validateQuantityForUnit(quantity, unit);
    if (quantityError) {
      return res.status(400).json({ error: quantityError });
    }

    // Renaming (fixing a typo) points the row at the right catalog ingredient.
    let ingredientId = null;
    if (typeof name === "string") {
      if (!name.trim()) {
        return res.status(400).json({ error: "Ingredient name is required." });
      }
      if (name.trim().length > 60 || /[,;\n]/.test(name)) {
        return res.status(400).json({ error: "Use one item name, up to 60 characters.", field: "name" });
      }
      ingredientId = await findOrCreateGroceryIngredient(name);
    }

    const result = await query(
      `UPDATE grocery_lists SET
         quantity      = COALESCE($1, quantity),
         unit          = COALESCE($2, unit),
         notes         = COALESCE($3, notes),
         ingredient_id = COALESCE($6, ingredient_id),
         updated_at    = NOW()
       WHERE grocery_item_id = $4 AND user_id = $5
       RETURNING grocery_item_id`,
      [quantity ?? null, unit ?? null, notes ?? null, req.params.id, req.user.user_id, ingredientId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Grocery item not found." });
    }

    const joined = await query(
      `SELECT
        gl.grocery_item_id,
        i.name_en AS ingredient_name,
        i.category,
        gl.quantity,
        gl.unit,
        gl.estimated_cost,
        gl.is_purchased,
        gl.notes,
        gl.priority,
        gl.created_at
      FROM grocery_lists gl
      JOIN ingredients i ON i.ingredient_id = gl.ingredient_id
      WHERE gl.grocery_item_id = $1`,
      [req.params.id]
    );

    res.json(joined.rows[0]);
  } catch (err) {
    console.error("PATCH /grocery/:id error:", err);
    res.status(500).json({ error: "Failed to update grocery item." });
  }
});

// PATCH /grocery/:id/purchase — mark item as purchased
router.patch("/:id/purchase", async (req, res) => {
  try {
    const { actual_cost } = req.body;
    const result = await query(
      `UPDATE grocery_lists SET
         is_purchased = TRUE,
         purchased_at = NOW(),
         actual_cost  = $1,
         updated_at   = NOW()
       WHERE grocery_item_id = $2 AND user_id = $3
       RETURNING grocery_item_id`,
      [actual_cost || null, req.params.id, req.user.user_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Grocery item not found." });
    }

    res.json({ message: "Item marked as purchased.", grocery_item_id: req.params.id });
  } catch (err) {
    console.error("PATCH /grocery/:id/purchase error:", err);
    res.status(500).json({ error: "Failed to update grocery item." });
  }
});

export default router;
