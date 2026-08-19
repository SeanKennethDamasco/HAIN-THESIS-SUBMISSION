import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";

const router = Router();
const userManagementAccess = requireRole(["super_admin", "admin"]);

/**
 * @route   GET /api/users/deletion-queue
 * @desc    Kunin ang listahan ng mga users na nag-request ng account deletion (30-day grace period)
 * @access  Private (Admin Only)
 */
router.get(
  "/deletion-queue",
  verifyToken,
  userManagementAccess,
  async (req: Request, res: Response) => {
    try {
      const page = Math.max(parseInt((req.query.page as string) || "1", 10), 1);
      const limit = Math.min(
        Math.max(parseInt((req.query.limit as string) || "10", 10), 1),
        100,
      );
      const offset = (page - 1) * limit;

      const result = await pool.query(
        `
      SELECT 
        user_id AS "userId",
        COALESCE(username, display_name, email) AS username,
        COALESCE(display_name, username, email) AS "displayName",
        email,
        profile_image_url AS "profileImageUrl",
        deletion_requested_at AS "requestDate",
        status,
        GREATEST(
          0,
          30 - FLOOR(EXTRACT(EPOCH FROM (NOW() - deletion_requested_at)) / 86400)
        )::int AS "daysRemaining"
      FROM users 
      WHERE (status = 'pending_deletion' OR deletion_requested_at IS NOT NULL)
      AND deleted_at IS NULL
      ORDER BY deletion_requested_at ASC
      LIMIT $1 OFFSET $2
    `,
        [limit, offset],
      );

      const countResult = await pool.query(`
        SELECT COUNT(*)::int AS total
        FROM users
        WHERE (status = 'pending_deletion' OR deletion_requested_at IS NOT NULL)
        AND deleted_at IS NULL
      `);

      res.json({
        users: result.rows,
        total: countResult.rows[0]?.total || 0,
        page,
        limit,
      });
    } catch (err) {
      console.error("Error fetching deletion queue:", err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

/**
 * @route   PATCH /api/users/:userId/restore
 * @desc    I-cancel ang deletion request ng user (I-set sa NULL ang deletion_requested_at)
 * @access  Private (Admin Only)
 */
router.patch(
  "/:userId/restore",
  verifyToken,
  userManagementAccess,
  async (req: Request, res: Response) => {
    const userId = Array.isArray(req.params.userId)
      ? req.params.userId[0]
      : req.params.userId;
    const adminId = (req as any).user?.id ?? null;
    try {
      const result = await pool.query(
        `UPDATE users 
       SET deletion_requested_at = NULL, 
           status = 'active' -- I-reset ang status sa active
       WHERE user_id = $1 AND deleted_at IS NULL
       RETURNING user_id, email, username, display_name`,
        [userId],
      );

      if (result.rowCount === 0) {
        return res
          .status(404)
          .json({ message: "User not found or already deleted" });
      }

      const restoredUser = result.rows[0];
      await logAdminAction({
        adminId,
        module: "moderation",
        action: "restore_account",
        entityType: "user",
        entityId: restoredUser.user_id,
        description: `Restored deletion request for ${restoredUser.display_name || restoredUser.username || restoredUser.email}.`,
        metadata: {
          userId: restoredUser.user_id,
          email: restoredUser.email,
          username: restoredUser.username,
          displayName: restoredUser.display_name,
        },
        ...getAuditRequestDetails(req),
      });

      res.json({
        success: true,
        message:
          "Account restoration successful. Deletion request has been cancelled.",
      });
    } catch (err) {
      console.error("Error restoring account:", err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

/**
 * @route   POST /api/users/:userId/moderate
 * @desc    Ban, Suspend, o i-update ang moderation status ng user
 * @access  Private (Admin Only)
 */
router.post(
  "/:userId/moderate",
  verifyToken,
  userManagementAccess,
  async (req: Request, res: Response) => {
    const userId = Array.isArray(req.params.userId)
      ? req.params.userId[0]
      : req.params.userId;
    const { action, reason = null, suspendedUntil = null, banType = null } = req.body;
    const adminId = (req as any).user.id;
    const allowedActions = new Set(["suspend", "ban", "unban", "unsuspend"]);

    if (!allowedActions.has(action)) {
      return res.status(400).json({ message: "Invalid moderation action" });
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // 1. Sync sa user_moderation table
      const userResult = await client.query(
        `SELECT user_id, email, username, display_name, status
         FROM users
         WHERE user_id = $1 AND deleted_at IS NULL`,
        [userId],
      );

      if (userResult.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "User not found" });
      }

      const existing = await client.query(
        "SELECT id FROM user_moderation WHERE user_id = $1",
        [userId],
      );
      const targetUser = userResult.rows[0];

      if (existing.rows.length > 0) {
        await client.query(
          `UPDATE user_moderation 
           SET status = $1, reason = $2, suspended_until = $3, ban_type = $4, 
               actioned_by = $5, updated_at = NOW()
           WHERE user_id = $6`,
          [
            action,
            reason,
            suspendedUntil || null,
            banType || null,
            adminId,
            userId,
          ],
        );
      } else {
        await client.query(
          `INSERT INTO user_moderation 
            (user_id, status, reason, suspended_until, ban_type, actioned_by)
            VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            userId,
            action,
            reason,
            suspendedUntil || null,
            banType || null,
            adminId,
          ],
        );
      }

      // 2. I-SYNC ANG STATUS SA USERS TABLE
      // Kung 'suspend' ang action, 'suspended' dapat ang status sa users table
      let finalStatus = action;
      if (action === "unban" || action === "unsuspend") {
        finalStatus = "active";
      } else if (action === "suspend") {
        finalStatus = "suspended";
      } else if (action === "ban") {
        finalStatus = "banned";
      }

      const updatedUser = await client.query(
        `UPDATE users
         SET status = $1, is_active = $2
         WHERE user_id = $3
         RETURNING user_id, status, is_active`,
        [finalStatus, finalStatus === "active", userId],
      );

      await logAdminAction(
        {
          adminId,
          module: "moderation",
          action: `user_${action}`,
          entityType: "user",
          entityId: userId,
          description: `Updated user ${targetUser.display_name || targetUser.username || targetUser.email} to ${finalStatus}.`,
          metadata: {
            userId,
            previousStatus: targetUser.status,
            nextStatus: finalStatus,
            reason,
            suspendedUntil: suspendedUntil || null,
            banType: banType || null,
          },
          ...getAuditRequestDetails(req),
        },
        client,
      );

      await client.query("COMMIT");
      res.json({
        message: "User status updated successfully",
        user: updatedUser.rows[0],
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("Moderation Error:", err);
      res.status(500).json({ message: "Server error" });
    } finally {
      client.release();
    }
  },
);

/**
 * @route   GET /api/users/:userId/profile
 * @desc    Kunin ang profile details at posts ng isang user
 * @access  Private (Admin Only)
 */
router.get(
  "/:userId/profile",
  verifyToken,
  userManagementAccess,
  async (req: Request, res: Response) => {
    const userId = Array.isArray(req.params.userId)
      ? req.params.userId[0]
      : req.params.userId;

    try {
      const postColsResult = await pool.query(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'posts'`,
      );
      const postCols = new Set(postColsResult.rows.map((r) => r.column_name as string));

      const authorCol = postCols.has("user_id")
        ? "user_id"
        : postCols.has("author_id")
          ? "author_id"
          : null;

      const likesExpr = postCols.has("likes_count")
        ? "COALESCE(p.likes_count, 0)::int"
        : "0";
      const commentsExpr = postCols.has("comments_count")
        ? "COALESCE(p.comments_count, 0)::int"
        : "0";
      const optionalPostColumn = (column: string, alias = column) =>
        postCols.has(column) ? `p.${column} AS ${alias}` : `NULL AS ${alias}`;

      const [userResult, postsResult] = await Promise.all([
        pool.query(
          `SELECT
            user_id,
            COALESCE(display_name, username, email) AS display_name,
            email,
            profile_image_url,
            status,
            subscription_tier,
            first_name,
            last_name,
            created_at
          FROM users
          WHERE user_id = $1 AND deleted_at IS NULL`,
          [userId],
        ),
        authorCol
          ? pool.query(
              `SELECT
                p.id::text AS id,
                p.title,
                ${optionalPostColumn("description")},
                p.image_url,
                p.post_type,
                UPPER(p.status::text) AS status,
                ${likesExpr} AS likes_count,
                ${commentsExpr} AS comments_count,
                ${optionalPostColumn("visibility")},
                ${optionalPostColumn("ingredients")},
                ${optionalPostColumn("instructions")},
                ${optionalPostColumn(
                  postCols.has("substitutions") ? "substitutions" : "substitution",
                  "substitutions",
                )},
                p.created_at
              FROM posts p
              WHERE p.${authorCol} = $1
              ORDER BY p.created_at DESC
              LIMIT 50`,
              [userId],
            )
          : Promise.resolve({ rows: [] }),
      ]);

      if (userResult.rowCount === 0) {
        return res.status(404).json({ message: "User not found" });
      }

      res.json({
        user: userResult.rows[0],
        posts: postsResult.rows,
      });
    } catch (err) {
      console.error("Error fetching user profile:", err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

export default router;
