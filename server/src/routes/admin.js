import express from "express";
import dotenv from "dotenv";
import { query } from "../../db.js";
import { adminMiddleware } from "../middleware/adminAuth.js";
import { approvePost, rejectPost, needsRevisionPost } from "../services/postService.js";
import { authMiddleware } from "../middleware/auth.js";
import {
  NotificationType,
  broadcastSystemInfo,
  createNotification,
  createPostModerationNotification,
  formatPhilippineTimestamp,
} from "../services/notificationService.js";

dotenv.config();

const router = express.Router();

// API key middleware used by the admin panel web app.
function apiKeyAuth(req, res, next) {
  const key = req.headers["x-admin-api-key"];
  if (!key || key !== process.env.ADMIN_API_KEY) {
    return res.status(403).json({ error: "Invalid admin API key." });
  }
  next();
}

// Verify the requesting JWT user is an admin.
async function adminOnly(req, res, next) {
  try {
    const result = await query(
      "SELECT 1 FROM admins WHERE user_id = $1 LIMIT 1",
      [req.user.user_id],
    );

    if (result.rowCount === 0) {
      return res.status(403).json({ error: "Admin access required." });
    }

    next();
  } catch (err) {
    console.error("Admin check error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

// Allow either JWT admin token or the panel API key. (Also used by routes/ads.js.)
export function adminAuth(req, res, next) {
  const key = req.headers["x-admin-api-key"];
  if (key) return apiKeyAuth(req, res, next);
  return adminMiddleware(req, res, next);
}

// Ensure required columns exist on users/posts/recipes tables.
(async () => {
  const run = async (sql) => {
    try {
      await query(sql);
    } catch (err) {
      console.error("Admin migration error:", err.message);
    }
  };

  await run(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN DEFAULT FALSE`,
  );
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS rejection_reason TEXT`);
})();

router.get("/stats", apiKeyAuth, async (req, res) => {
  try {
    const result = await query(`
      SELECT
        (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL)::int AS total_users,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE)::int AS total_posts,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE AND COALESCE(status, 'approved') = 'approved')::int AS approved_posts,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE AND status IN ('pending','resubmitted'))::int AS pending_posts,
        (SELECT COUNT(*) FROM posts WHERE is_active = TRUE AND status IN ('rejected','permanently_rejected'))::int AS rejected_posts,
        (SELECT COUNT(*) FROM reports WHERE status IN ('pending','under_review'))::int AS open_reports
    `);

    const row = result.rows[0];
    return res.json({
      totalUsers: row.total_users,
      totalPosts: row.total_posts,
      approvedPosts: row.approved_posts,
      pendingPosts: row.pending_posts,
      rejectedPosts: row.rejected_posts,
      openReports: row.open_reports,
    });
  } catch (err) {
    console.error("Admin stats error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.get("/posts", adminAuth, async (req, res) => {
  try {
    const status = String(req.query.status || "pending").toLowerCase();
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const offset = parseInt(req.query.offset) || 0;

    let statusClause = "";
    let params = [];

    if (status === "pending") {
      statusClause = "AND p.status = 'pending'";
      params = [limit, offset];
    } else {
      const allowedStatuses = [
        "pending",
        "approved",
        "rejected",
        "permanently_rejected",
      ];
      const safeStatus = allowedStatuses.includes(status) ? status : "pending";
      statusClause = "AND p.status = $1";
      params = [safeStatus, limit, offset];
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
        COALESCE(p.rejection_reason, p.admin_remarks) AS "rejectionReason",
        p.admin_remarks    AS "adminRemarks",
        p.edit_attempts    AS "editAttempts",
        COALESCE(p.tags, ARRAY[]::TEXT[])      AS tags,
        COALESCE(p.ingredients, '[]'::jsonb)   AS ingredients,
        COALESCE(to_jsonb(p.instructions), '[]'::jsonb)  AS instructions,
        p.cuisine,
        p.cooking_time     AS "cookingTime",
        p.servings,
        COALESCE(p.meal_type, '[]'::jsonb)     AS "mealType",
        COALESCE(p.course_type, '[]'::jsonb)   AS "courseType",
        COALESCE(p.food_category, '[]'::jsonb) AS "foodCategory",
        COALESCE(p.allergens, '[]'::jsonb)     AS allergens,
        COALESCE(p.dietary_tags, '[]'::jsonb)  AS "dietaryTags",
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
      WHERE p.is_active = TRUE
        ${statusClause}
      ORDER BY p.created_at ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image,
      video: row.video,
      postType: row.postType,
      visibility: row.visibility,
      status: row.status?.toLowerCase(),
      rejectionReason: row.rejectionReason ?? null,
      adminRemarks: row.adminRemarks ?? null,
      editAttempts: row.editAttempts ?? 0,
      canGiveRevision: (row.editAttempts ?? 0) < 1,
      tags: row.tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      cuisine: row.cuisine,
      cookingTime: row.cookingTime,
      servings: row.servings,
      mealType: row.mealType || [],
      courseType: row.courseType || [],
      foodCategory: row.foodCategory || [],
      allergens: row.allergens || [],
      dietaryTags: row.dietaryTags || [],
      createdAt: row.createdAt,
      reviewedAt: row.reviewedAt,
      user: {
        id: row.user_id,
        username: row.username,
        name:
          row.display_name ||
          [row.first_name, row.last_name].filter(Boolean).join(" ") ||
          row.username,
        avatar: row.profile_image_url ?? null,
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Admin get posts error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.patch("/posts/:id/approve", adminAuth, async (req, res) => {
  try {
    const result = await approvePost(req.params.id);
    await createPostModerationNotification({
      userId: result.user_id,
      postId: result.post_id,
      currentStatus: "approved",
      postType: result.post_type || "standard",
      submittedAt: result.reviewed_at || new Date().toISOString(),
      postTitle: result.title || null,
    }).catch((err) => console.error("post accepted notification error:", err));
    return res.json({ message: "Post approved.", ...result });
  } catch (err) {
    console.error("Admin approve error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.patch("/posts/:id/reject", adminAuth, async (req, res) => {
  try {
    const { reason } = req.body;

    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: "A rejection reason is required." });
    }

    const result = await rejectPost(req.params.id, reason.trim());
    await createPostModerationNotification({
      userId: result.user_id,
      postId: result.post_id,
      currentStatus: "rejected",
      postType: result.post_type || "standard",
      adminRemarks: result.admin_remarks || reason.trim(),
      submittedAt: result.reviewed_at || new Date().toISOString(),
      postTitle: result.title || null,
    }).catch((err) => console.error("post rejected notification error:", err));
    return res.json({ message: "Post rejected.", ...result });
  } catch (err) {
    console.error("Admin reject error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.patch("/posts/:id/needs-revision", adminAuth, async (req, res) => {
  try {
    const { reason } = req.body;

    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: "A revision reason is required." });
    }

    const result = await needsRevisionPost(req.params.id, reason.trim());
    await createPostModerationNotification({
      userId: result.user_id,
      postId: result.post_id,
      currentStatus: "revision",
      postType: result.post_type || "standard",
      adminRemarks: result.admin_remarks || reason.trim(),
      submittedAt: result.reviewed_at || new Date().toISOString(),
      postTitle: result.title || null,
    }).catch((err) => console.error("post revision notification error:", err));
    return res.json({
      message: "Post returned to user for revision. They have one chance to edit and resubmit.",
      ...result,
    });
  } catch (err) {
    console.error("Admin needs-revision error:", err);
    return res.status(400).json({ error: err.message });
  }
});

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
      [days],
    );

    return res.json({ data: result.rows });
  } catch (err) {
    console.error("Admin DAU error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.get("/dau/today", authMiddleware, adminOnly, async (req, res) => {
  try {
    const result = await query(
      `SELECT COUNT(DISTINCT user_id)::int AS count
       FROM daily_active_users
       WHERE activity_date = CURRENT_DATE`,
    );

    return res.json({
      date: new Date().toISOString().split("T")[0],
      count: result.rows[0].count,
    });
  } catch (err) {
    console.error("Admin DAU today error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// PATCH /admin/reports/:id/status — update report status + notify reporter/post owner
router.patch("/reports/:id/status", adminAuth, async (req, res) => {
  try {
    const { status, admin_notes, action_type } = req.body;
    const allowedStatuses = ["pending", "under_review", "resolved", "dismissed"];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ error: "Invalid status." });
    }

    const reportResult = await query(
      `UPDATE reports SET status = $1, admin_notes = COALESCE($2, admin_notes), updated_at = NOW()
       WHERE report_id = $3
       RETURNING report_id, report_type, target_id, target_owner_user_id, reporter_user_id, status`,
      [status, admin_notes || null, req.params.id]
    );

    if (reportResult.rowCount === 0) {
      return res.status(404).json({ error: "Report not found." });
    }

    const report = reportResult.rows[0];

    // Notify the reporter that their report is being reviewed
    if (status === "under_review" && report.reporter_user_id) {
      createNotification({
        userId: report.reporter_user_id,
        type: NotificationType.REPORT_SENT,
        title: "Reviewing your report",
        message: `Your report is currently being reviewed by our team. Reviewed at ${formatPhilippineTimestamp(new Date())}.`,
        data: { report_id: report.report_id, target_id: report.target_id },
      }).catch((err) => console.error("report reviewing notification error:", err));
    }

    // If resolved: notify reporter + optionally hide the post and notify its owner
    if (status === "resolved" && report.report_type === "post" && report.target_id) {
      // Hide the post
      const postResult = await query(
        `UPDATE posts SET is_active = FALSE WHERE id = $1 RETURNING user_id, title`,
        [report.target_id]
      );

      if (postResult.rowCount > 0) {
        const post = postResult.rows[0];
        // Notify post owner
        createNotification({
          userId: post.user_id,
          type: NotificationType.REPORT_ACTION,
          title: "Post Hidden",
          message: `Your post "${post.title || "Untitled"}" has been hidden due to community guidelines.`,
          data: {
            report_id: report.report_id,
            post_id: report.target_id,
            report_type: "post",
            action_type: action_type || "remove_content",
          },
        }).catch((err) => console.error("post hidden notification error:", err));
      }

      if (report.reporter_user_id) {
        createNotification({
          userId: report.reporter_user_id,
          type: NotificationType.REPORT_SENT,
          title: "Report Resolved",
          message: `Thank you. The post you reported has been reviewed and removed. Reviewed at ${formatPhilippineTimestamp(new Date())}.`,
          data: { report_id: report.report_id, post_id: report.target_id },
        }).catch((err) => console.error("report resolved notification error:", err));
      }
    }

    if (status === "resolved" && report.report_type !== "post" && report.target_owner_user_id) {
      createNotification({
        userId: report.target_owner_user_id,
        type: NotificationType.REPORT_ACTION,
        title: "Content Action",
        message: `Your content has been actioned due to community guidelines. Reviewed at ${formatPhilippineTimestamp(new Date())}.`,
        data: {
          report_id: report.report_id,
          target_id: report.target_id,
          report_type: report.report_type,
          action_type: action_type || null,
        },
      }).catch((err) => console.error("report action notification error:", err));
    }

    if (status === "resolved" && action_type && report.target_owner_user_id) {
      // Warn actions apply to all report types and don't necessarily hide content
      if (action_type === "warn") {
        createNotification({
          userId: report.target_owner_user_id,
          type: NotificationType.REPORT_ACTION,
          title: "Community Guideline Warning",
          message: `You have received a warning for violating our community guidelines. Reviewed at ${formatPhilippineTimestamp(new Date())}.`,
          data: {
            report_id: report.report_id,
            target_id: report.target_id,
            report_type: report.report_type,
            action_type: "warn",
          },
        }).catch((err) => console.error("warn notification error:", err));
      }
    }

    return res.json({ message: "Report status updated.", report_id: report.report_id, status });
  } catch (err) {
    console.error("Admin update report status error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// GET /admin/reports — list reports
router.get("/reports", adminAuth, async (req, res) => {
  try {
    const status = req.query.status || "pending";
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const offset = parseInt(req.query.offset) || 0;

    const result = await query(
      `SELECT r.report_id, r.report_type, r.target_id, r.target_subtype,
              r.reason_category, r.reason_text, r.status, r.admin_notes, r.created_at,
              r.reporter_user_id,
              ru.username AS reporter_username, ru.display_name AS reporter_name,
              CASE WHEN r.report_type = 'post' THEN p.title END AS post_title,
              CASE WHEN r.report_type = 'post' THEN p.image_url END AS post_image
       FROM reports r
       LEFT JOIN users ru ON ru.user_id = r.reporter_user_id
       LEFT JOIN posts p ON r.report_type = 'post' AND p.id = r.target_id
       WHERE r.status = $1
       ORDER BY r.created_at DESC
       LIMIT $2 OFFSET $3`,
      [status, limit, offset]
    );

    return res.json(result.rows);
  } catch (err) {
    console.error("Admin get reports error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// POST /admin/announcements — broadcast system_announcement to all users
router.post("/announcements", adminAuth, async (req, res) => {
  try {
    const { title, message } = req.body;
    if (!title?.trim() || !message?.trim()) {
      return res.status(400).json({ error: "Title and message are required." });
    }

    await broadcastSystemInfo({
      title: `Update from HAIN Devs: ${title.trim()}`,
      message: message.trim(),
    });

    const countResult = await query(
      `SELECT COUNT(*) FROM users WHERE deleted_at IS NULL`
    );

    return res.json({
      message: "Announcement sent.",
      recipients: parseInt(countResult.rows[0].count),
    });
  } catch (err) {
    console.error("Admin announcement error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// POST /admin/users/:userId/ban — Ban a user account
router.post("/users/:userId/ban", adminAuth, async (req, res) => {
  try {
    const { reason } = req.body;
    const userId = req.params.userId;

    if (!reason?.trim()) {
      return res.status(400).json({ error: "Ban reason is required." });
    }

    // Check if user exists
    const userResult = await query(
      `SELECT user_id, email, display_name, account_status FROM users WHERE user_id = $1 LIMIT 1`,
      [userId]
    );

    if (userResult.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    const user = userResult.rows[0];
    
    if (user.account_status === "banned") {
      return res.status(400).json({ error: "User is already banned." });
    }

    // Ban the user
    await query(
      `UPDATE users
       SET account_status = 'banned',
           banned_at = timezone('Asia/Manila', NOW()),
           ban_reason = $1,
           is_active = FALSE,
           updated_at = NOW()
       WHERE user_id = $2`,
      [reason.trim(), userId]
    );

    // Revoke all refresh tokens for this user
    await query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId]
    );

    // Notify the user
    createNotification({
      userId,
      type: NotificationType.ADMIN_ACTION,
      title: "Account Banned",
      message: `Your account has been banned for the following reason: ${reason.trim()}. Banned at ${formatPhilippineTimestamp(new Date())}.`,
      data: { action: "banned", reason: reason.trim() },
    }).catch((err) => console.error("Ban notification error:", err));

    return res.json({
      message: "User banned successfully.",
      userId,
      email: user.email,
      displayName: user.display_name,
    });
  } catch (err) {
    console.error("Admin ban user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// POST /admin/users/:userId/suspend — Suspend a user account
router.post("/users/:userId/suspend", adminAuth, async (req, res) => {
  try {
    const { reason, durationDays } = req.body;
    const userId = req.params.userId;

    if (!reason?.trim()) {
      return res.status(400).json({ error: "Suspension reason is required." });
    }

    const duration = durationDays ? parseInt(durationDays) : 7;

    // Check if user exists
    const userResult = await query(
      `SELECT user_id, email, display_name, account_status FROM users WHERE user_id = $1 LIMIT 1`,
      [userId]
    );

    if (userResult.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    const user = userResult.rows[0];
    
    if (user.account_status === "banned") {
      return res.status(400).json({ error: "Cannot suspend a banned user." });
    }

    // Suspend the user
    await query(
      `UPDATE users
       SET account_status = 'suspended',
           suspended_at = timezone('Asia/Manila', NOW()),
           suspension_reason = $1,
           updated_at = NOW()
       WHERE user_id = $2`,
      [reason.trim(), userId]
    );

    // Revoke all refresh tokens for this user
    await query(
      `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId]
    );

    // Notify the user
    createNotification({
      userId,
      type: NotificationType.ADMIN_ACTION,
      title: "Account Suspended",
      message: `Your account has been suspended for ${duration} days for the following reason: ${reason.trim()}. Suspended at ${formatPhilippineTimestamp(new Date())}.`,
      data: { action: "suspended", reason: reason.trim(), durationDays: duration },
    }).catch((err) => console.error("Suspend notification error:", err));

    return res.json({
      message: "User suspended successfully.",
      userId,
      email: user.email,
      displayName: user.display_name,
      durationDays: duration,
    });
  } catch (err) {
    console.error("Admin suspend user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// POST /admin/users/:userId/unsuspend — Unsuspend a user account
router.post("/users/:userId/unsuspend", adminAuth, async (req, res) => {
  try {
    const userId = req.params.userId;

    // Check if user exists
    const userResult = await query(
      `SELECT user_id, email, display_name, account_status FROM users WHERE user_id = $1 LIMIT 1`,
      [userId]
    );

    if (userResult.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    const user = userResult.rows[0];
    
    if (user.account_status !== "suspended") {
      return res.status(400).json({ error: "User is not currently suspended." });
    }

    // Unsuspend the user
    await query(
      `UPDATE users
       SET account_status = 'active',
           suspended_at = NULL,
           suspension_reason = NULL,
           is_active = TRUE,
           updated_at = NOW()
       WHERE user_id = $1`,
      [userId]
    );

    // Notify the user
    createNotification({
      userId,
      type: NotificationType.ADMIN_ACTION,
      title: "Account Unsuspended",
      message: `Your account has been unsuspended. You can now use HAIN again. Unsuspended at ${formatPhilippineTimestamp(new Date())}.`,
      data: { action: "unsuspended" },
    }).catch((err) => console.error("Unsuspend notification error:", err));

    return res.json({
      message: "User unsuspended successfully.",
      userId,
      email: user.email,
      displayName: user.display_name,
    });
  } catch (err) {
    console.error("Admin unsuspend user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// POST /admin/users/:userId/unban — Unban a user account
router.post("/users/:userId/unban", adminAuth, async (req, res) => {
  try {
    const userId = req.params.userId;

    // Check if user exists
    const userResult = await query(
      `SELECT user_id, email, display_name, account_status FROM users WHERE user_id = $1 LIMIT 1`,
      [userId]
    );

    if (userResult.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    const user = userResult.rows[0];
    
    if (user.account_status !== "banned") {
      return res.status(400).json({ error: "User is not currently banned." });
    }

    // Unban the user
    await query(
      `UPDATE users
       SET account_status = 'active',
           banned_at = NULL,
           ban_reason = NULL,
           is_active = TRUE,
           updated_at = NOW()
       WHERE user_id = $1`,
      [userId]
    );

    // Notify the user
    createNotification({
      userId,
      type: NotificationType.ADMIN_ACTION,
      title: "Account Unbanned",
      message: `Your account has been unbanned. You can now use HAIN again. Unbanned at ${formatPhilippineTimestamp(new Date())}.`,
      data: { action: "unbanned" },
    }).catch((err) => console.error("Unban notification error:", err));

    return res.json({
      message: "User unbanned successfully.",
      userId,
      email: user.email,
      displayName: user.display_name,
    });
  } catch (err) {
    console.error("Admin unban user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// GET /admin/users/:userId — Get user account status
router.get("/users/:userId", adminAuth, async (req, res) => {
  try {
    const userId = req.params.userId;

    const result = await query(
      `SELECT user_id, email, display_name, username, is_active, account_status,
              banned_at, suspended_at, ban_reason, suspension_reason, created_at
       FROM users
       WHERE user_id = $1
       LIMIT 1`,
      [userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    return res.json({ user: result.rows[0] });
  } catch (err) {
    console.error("Admin get user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// GET /admin/users — List users with account status
router.get("/users", adminAuth, async (req, res) => {
  try {
    const status = req.query.status || "all";
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const offset = parseInt(req.query.offset) || 0;

    let queryText = `
      SELECT user_id, email, display_name, username, is_active, account_status,
             banned_at, suspended_at, created_at
      FROM users
      WHERE deleted_at IS NULL
    `;
    const params = [];

    if (status !== "all") {
      queryText += ` AND account_status = $1`;
      params.push(status);
    }

    queryText += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);

    const result = await query(queryText, params);

    return res.json({
      users: result.rows,
      limit,
      offset,
    });
  } catch (err) {
    console.error("Admin list users error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

export default router;
