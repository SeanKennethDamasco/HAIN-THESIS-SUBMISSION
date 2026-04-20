import express from "express";
import { query } from "../../db.js";
import { adminMiddleware } from "../middleware/adminAuth.js";
import { authMiddleware } from "../middleware/auth.js";
import { approvePost, rejectPost } from "../services/postService.js";

const router = express.Router();

// API key middleware — used by the admin panel web app
function apiKeyMiddleware(req, res, next) {
  const key = req.headers["x-admin-api-key"];
  if (!key || key !== process.env.ADMIN_API_KEY) {
    return res.status(403).json({ error: "Invalid admin API key." });
  }
  next();
}

// Verify the requesting user is an admin (JWT-based)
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

// Allow either JWT admin token OR the panel API key
function adminAuth(req, res, next) {
  const key = req.headers["x-admin-api-key"];
  if (key) return apiKeyMiddleware(req, res, next);
  return adminMiddleware(req, res, next);
}

// Ensure required columns exist on users/posts/recipes tables
(async () => {
  const run = async (sql) => {
    try { await query(sql); } catch (e) { console.error("Admin migration error:", e.message); }
  };
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS rejection_reason TEXT`);
})();

// ─────────────────────────────────────────────────────────────────────────────
// GET /admin/stats
// Dashboard counts: posts by status, total users, open reports
// ─────────────────────────────────────────────────────────────────────────────
router.get("/stats", apiKeyMiddleware, async (req, res) => {
  try {
    const result = await query(`
      SELECT
        (SELECT COUNT(*) FROM users WHERE is_active = TRUE)                                                          AS total_users,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE AND COALESCE(status,'approved') = 'approved')            AS approved_posts,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE AND status IN ('pending','resubmitted'))                 AS pending_posts,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE AND status IN ('rejected','permanently_rejected'))       AS rejected_posts,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE)                                                         AS total_posts,
        (SELECT COUNT(*) FROM post_reports)                                                                         AS open_reports
    `);

    const row = result.rows[0];
    return res.json({
      totalUsers:    parseInt(row.total_users),
      totalPosts:    parseInt(row.total_posts),
      approvedPosts: parseInt(row.approved_posts),
      pendingPosts:  parseInt(row.pending_posts),
      rejectedPosts: parseInt(row.rejected_posts),
      openReports:   parseInt(row.open_reports),
    });
  } catch (err) {
    console.error("Admin stats error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /admin/posts
// All posts pending admin review (status: 'pending' or 'resubmitted')
// ─────────────────────────────────────────────────────────────────────────────
router.get("/posts", adminAuth, async (req, res) => {
  try {
    const { status = "pending", limit = 50, offset = 0 } = req.query;

    const allowedStatuses = ["pending", "resubmitted", "approved", "rejected", "permanently_rejected"];
    const safeStatus = allowedStatuses.includes(status) ? status : "pending";

    const result = await query(
      `SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        p.post_type,
        p.visibility,
        p.status,
        p.rejection_reason,
        p.edit_attempts,
        p.tags,
        p.ingredients,
        p.instructions,
        p.cuisine,
        p.cooking_time,
        p.servings,
        p.meal_type,
        p.course_type,
        p.food_category,
        p.allergens,
        p.dietary_tags,
        p.created_at,
        p.reviewed_at,
        u.user_id,
        u.username,
        u.display_name,
        u.profile_image_url
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      WHERE p.status = $1
        AND p.is_active = TRUE
      ORDER BY p.created_at ASC
      LIMIT $2 OFFSET $3`,
      [safeStatus, parseInt(limit), parseInt(offset)]
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      video: row.video_url,
      postType: row.post_type,
      visibility: row.visibility,
      status: row.status,
      rejectionReason: row.rejection_reason,
      editAttempts: row.edit_attempts,
      tags: row.tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      cuisine: row.cuisine,
      cookingTime: row.cooking_time,
      servings: row.servings,
      mealType: row.meal_type || [],
      courseType: row.course_type || [],
      foodCategory: row.food_category || [],
      allergens: row.allergens || [],
      dietaryTags: row.dietary_tags || [],
      createdAt: row.created_at,
      reviewedAt: row.reviewed_at,
      user: {
        id: row.user_id,
        username: row.username,
        name: row.display_name || row.username,
        avatar: row.profile_image_url,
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

// ─────────────────────────────────────────────────────────────────────────────
// GET /admin/dau
// Returns daily active user counts.
//
// Query params:
//   days — how many past days to return (default: 30, max: 90)
//
// Example response:
//   { data: [{ date: "2026-04-14", count: 42 }, ...] }
// ─────────────────────────────────────────────────────────────────────────────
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

// ─────────────────────────────────────────────────────────────────────────────
// GET /admin/dau/today
// Returns today's active user count only.
// ─────────────────────────────────────────────────────────────────────────────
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