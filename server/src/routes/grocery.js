import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";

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

// POST /grocery — add item to grocery list (upsert by user + ingredient)
router.post("/", async (req, res) => {
  try {
    const { name, quantity, unit, estimated_cost, notes, priority } = req.body;

    if (!name?.trim()) {
      return res.status(400).json({ error: "Ingredient name is required." });
    }

    // 1. Find or create ingredient by name (same pattern as pantry)
    let ingredientResult = await query(
      `SELECT ingredient_id FROM ingredients WHERE LOWER(name_en) = LOWER($1)`,
      [name.trim()]
    );

    let ingredientId;
    if (ingredientResult.rows.length === 0) {
      const inserted = await query(
        `INSERT INTO ingredients (ingredient_id, name_en, category)
         VALUES (gen_random_uuid(), $1, 'other')
         RETURNING ingredient_id`,
        [name.trim()]
      );
      ingredientId = inserted.rows[0].ingredient_id;
    } else {
      ingredientId = ingredientResult.rows[0].ingredient_id;
    }

    // 2. Check if item already exists for this user + ingredient
    const existing = await query(
      `SELECT grocery_item_id FROM grocery_lists WHERE user_id = $1 AND ingredient_id = $2`,
      [req.user.user_id, ingredientId]
    );

    let groceryItemId;
    if (existing.rows.length > 0) {
      // Update existing row
      groceryItemId = existing.rows[0].grocery_item_id;
      await query(
        `UPDATE grocery_lists SET
           quantity       = $1,
           unit           = $2,
           estimated_cost = $3,
           notes          = $4,
           priority       = $5,
           is_purchased   = FALSE,
           updated_at     = NOW()
         WHERE grocery_item_id = $6`,
        [quantity || null, unit || null, estimated_cost || null, notes || null, priority ?? 1, groceryItemId]
      );
    } else {
      // Insert new row
      const inserted = await query(
        `INSERT INTO grocery_lists
           (grocery_item_id, user_id, ingredient_id, quantity, unit, estimated_cost, notes, priority)
         VALUES
           (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7)
         RETURNING grocery_item_id`,
        [req.user.user_id, ingredientId, quantity || null, unit || null, estimated_cost || null, notes || null, priority ?? 1]
      );
      groceryItemId = inserted.rows[0].grocery_item_id;
    }

    const upsert = { rows: [{ grocery_item_id: groceryItemId }] };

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
