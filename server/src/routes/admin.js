import express from "express";
import dotenv from "dotenv";
import { query } from "../../db.js";
import { adminMiddleware } from "../middleware/adminAuth.js";
import { approvePost, rejectPost } from "../services/postService.js";
import { authMiddleware } from "../middleware/auth.js";

const router = express.Router();

dotenv.config();

const ADMIN_API_KEY = process.env.ADMIN_API_KEY;

// ── API key middleware (used by admin dashboard) ──────────────────────────────
function apiKeyAuth(req, res, next) {
  const key = req.headers["x-admin-api-key"];
  if (!key || key !== process.env.ADMIN_API_KEY) {
    return res.status(403).json({ error: "Invalid admin API key." });
  }
  next();
}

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

// Ensure is_admin column exists on users table
(async () => {
  const run = async (sql) => {
    try { await query(sql); } catch (e) { console.error("Admin migration error:", e.message); }
  };
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS rejection_reason TEXT`);
})();

// Allow either JWT admin token OR the panel API key
function adminAuth(req, res, next) {
  const key = req.headers["x-admin-api-key"];
  if (key) return apiKeyAuth(req, res, next);
  return adminMiddleware(req, res, next);
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /admin/stats
// Dashboard counts: posts by status, total users, open reports
// ─────────────────────────────────────────────────────────────────────────────
router.get("/stats", apiKeyAuth, async (req, res) => {
  try {
    const result = await query(`
      SELECT
        (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL)::int                                     AS total_users,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE)::int                                       AS total_posts,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE AND status = 'approved')::int               AS approved_posts,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE AND status IN ('pending','resubmitted'))::int AS pending_posts,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE AND status IN ('rejected','permanently_rejected'))::int AS rejected_posts,
        (SELECT COUNT(*) FROM reports WHERE status IN ('pending','under_review'))::int                 AS open_reports
    `);

    const row = result.rows[0];
    return res.json({
      totalUsers:    row.total_users,
      totalPosts:    row.total_posts,
      approvedPosts: row.approved_posts,
      pendingPosts:  row.pending_posts,
      rejectedPosts: row.rejected_posts,
      openReports:   row.open_reports,
    });
  } catch (err) {
    console.error("Admin stats error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /admin/posts
 * List posts filtered by status.
 * Query params: status (default: pending), limit (default: 50), offset (default: 0)
 */
router.get("/posts", apiKeyAuth, async (req, res) => {
  try {
    const status = req.query.status || "pending";
    const limit  = Math.min(parseInt(req.query.limit)  || 50, 200);
    const offset = parseInt(req.query.offset) || 0;

    // Support "pending" to match both pending and resubmitted (case-insensitive)
    let statusFilter;
    if (status === "pending") {
      statusFilter = `LOWER(p.status) IN ('pending', 'resubmitted')`;
    } else {
      statusFilter = `LOWER(p.status) = '${status.toLowerCase().replace(/'/g, "''")}'`;
    }

    const result = await query(
      `SELECT
        p.id,
        p.title,
        p.description,
        p.image_url        AS image,
        p.video_url        AS video,
        p.post_type        AS "postType",
        p.visibility,
        p.status,
        p.rejection_reason AS "rejectionReason",
        p.edit_attempts    AS "editAttempts",
        COALESCE(p.tags, ARRAY[]::TEXT[])     AS tags,
        COALESCE(p.ingredients, '[]'::jsonb)  AS ingredients,
        COALESCE(p.instructions, '[]'::jsonb) AS instructions,
        p.cuisine,
        p.cooking_time     AS "cookingTime",
        p.servings,
        COALESCE(p.meal_type, '[]'::jsonb)    AS "mealType",
        COALESCE(p.course_type, '[]'::jsonb)  AS "courseType",
        COALESCE(p.food_category, '[]'::jsonb) AS "foodCategory",
        COALESCE(p.allergens, '[]'::jsonb)    AS allergens,
        COALESCE(p.dietary_tags, '[]'::jsonb) AS "dietaryTags",
        p.created_at       AS "createdAt",
        p.reviewed_at      AS "reviewedAt",
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url
       FROM posts p
       JOIN users u ON p.user_id = u.user_id
       WHERE p.is_active = TRUE AND ${statusFilter}
       ORDER BY p.created_at ASC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );

    const posts = result.rows.map((row) => ({
      id:              row.id,
      title:           row.title,
      description:     row.description,
      image:           row.image,
      video:           row.video,
      postType:        row.postType,
      visibility:      row.visibility,
      status:          row.status?.toLowerCase(),
      rejectionReason: row.rejectionReason ?? null,
      editAttempts:    row.editAttempts ?? 0,
      tags:            row.tags || [],
      ingredients:     row.ingredients || [],
      instructions:    row.instructions || [],
      cuisine:         row.cuisine,
      cookingTime:     row.cookingTime,
      servings:        row.servings,
      mealType:        row.mealType || [],
      courseType:      row.courseType || [],
      foodCategory:    row.foodCategory || [],
      allergens:       row.allergens || [],
      dietaryTags:     row.dietaryTags || [],
      createdAt:       row.createdAt,
      reviewedAt:      row.reviewedAt,
      user: {
        id:       row.user_id,
        username: row.username,
        name:     row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar:   row.profile_image_url ?? null,
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Admin get posts error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /admin/posts/:id/approve
// Approves the post — syncs both posts + recipes atomically
// ─────────────────────────────────────────────────────────────────────────────
router.patch("/posts/:id/approve", adminAuth, async (req, res) => {
  try {
    const result = await approvePost(req.params.id);
    return res.json({ message: "Post approved.", ...result });
  } catch (err) {
    console.error("Admin approve error:", err);
    return res.status(400).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PATCH /admin/posts/:id/reject
// Rejects with a reason.
//   - edit_attempts = 0  → status: 'rejected'               (1 edit chance)
//   - edit_attempts >= 1 → status: 'permanently_rejected'   (no more chances)
// ─────────────────────────────────────────────────────────────────────────────
router.patch("/posts/:id/reject", adminAuth, async (req, res) => {
  try {
    const { reason } = req.body;

    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: "A rejection reason is required." });
    }

    const result = await rejectPost(req.params.id, reason.trim());

    const message = result.final_status === "permanently_rejected"
      ? "Post permanently rejected. User has no more edit chances."
      : "Post rejected. User has been given one chance to edit and resubmit.";

    return res.json({ message, ...result });
  } catch (err) {
    console.error("Admin reject error:", err);
    return res.status(400).json({ error: err.message });
  }
});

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

    return res.json({
      date:  new Date().toISOString().split("T")[0],
      count: result.rows[0].count,
    });
  } catch (err) {
    console.error("Admin DAU today error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

export default router;
