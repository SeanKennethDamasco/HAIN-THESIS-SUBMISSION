import express from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";

const router = express.Router();

// Verify the requesting user is an admin
async function adminOnly(req, res, next) {
  const result = await query(
    "SELECT 1 FROM admins WHERE user_id = $1 LIMIT 1",
    [req.user.user_id]
  );
  if (result.rowCount === 0) {
    return res.status(403).json({ error: "Admin access required." });
  }
  next();
}

/**
 * GET /admin/dau
 * Returns daily active user counts.
 *
 * Query params:
 *   days  — how many past days to return (default: 30, max: 90)
 *
 * Example response:
 *   { data: [{ date: "2026-04-14", count: 42 }, ...] }
 */
router.get("/dau", authMiddleware, adminOnly, async (req, res) => {
  try {
    const days = Math.min(parseInt(req.query.days) || 30, 90);

    const result = await query(
      `SELECT
         activity_date AS date,
         COUNT(DISTINCT user_id)::int AS count
       FROM daily_active_users
       WHERE activity_date >= CURRENT_DATE - ($1 - 1) * INTERVAL '1 day'
       GROUP BY activity_date
       ORDER BY activity_date DESC`,
      [days]
    );

    return res.json({ data: result.rows });
  } catch (err) {
    console.error("Admin DAU error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /admin/dau/today
 * Returns today's active user count only.
 */
router.get("/dau/today", authMiddleware, adminOnly, async (req, res) => {
  try {
    const result = await query(
      `SELECT COUNT(DISTINCT user_id)::int AS count
       FROM daily_active_users
       WHERE activity_date = CURRENT_DATE`
    );

    return res.json({ date: new Date().toISOString().split("T")[0], count: result.rows[0].count });
  } catch (err) {
    console.error("Admin DAU today error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

export default router;
