import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";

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

// POST /pantry — add or update a pantry item (optimized: 2 queries instead of 4)
router.post("/", async (req, res) => {
  try {
    const { name, category, quantity, unit, expiryDate, notes } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: "Ingredient name is required." });
    }

    const trimmedName = name.trim();
    const ingredientCategory = category || "other";

    // Query 1: Insert ingredient if not exists, then upsert pantry and return joined result
    const result = await query(
      `WITH ins_ingredient AS (
        INSERT INTO ingredients (ingredient_id, name_en, category)
        VALUES (gen_random_uuid(), $2, $3)
        ON CONFLICT DO NOTHING
        RETURNING ingredient_id
      ),
      selected_ingredient AS (
        SELECT ingredient_id FROM ins_ingredient
        UNION ALL
        SELECT ingredient_id FROM ingredients WHERE LOWER(name_en) = LOWER($2)
        LIMIT 1
      ),
      pantry_upsert AS (
        INSERT INTO user_pantry (pantry_id, user_id, ingredient_id, quantity, unit, expiry_date, notes)
        SELECT gen_random_uuid(), $1, si.ingredient_id, $4, $5, $6, $7
        FROM selected_ingredient si
        ON CONFLICT (user_id, ingredient_id)
        DO UPDATE SET
          quantity = EXCLUDED.quantity,
          unit = EXCLUDED.unit,
          expiry_date = EXCLUDED.expiry_date,
          notes = EXCLUDED.notes,
          updated_at = NOW()
        RETURNING pantry_id, ingredient_id, quantity, unit, expiry_date, purchase_date, notes, created_at
      )
      SELECT
        pu.pantry_id,
        i.name_en AS ingredient_name,
        i.category,
        pu.quantity,
        pu.unit,
        pu.expiry_date,
        pu.purchase_date,
        pu.notes,
        pu.created_at
      FROM pantry_upsert pu
      JOIN ingredients i ON i.ingredient_id = pu.ingredient_id`,
      [
        req.user.user_id,
        trimmedName,
        ingredientCategory,
        quantity || null,
        unit || null,
        expiryDate || null,
        notes || null,
      ]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("POST /pantry error:", err);
    res.status(500).json({ error: "Failed to add pantry item." });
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
