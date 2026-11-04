import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";
import { moderateLegacyUserInTransaction, LegacyModerationError, type LegacyModerationAction } from "../moderation/legacyModerationAction";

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
    const body = (req.body ?? {}) as Record<string, unknown>;
    const { action } = body;
    const adminId = (req as any).user.id;
    const allowedActions = new Set<LegacyModerationAction>(["suspend", "ban", "unban", "unsuspend"]);

    if (typeof action !== "string" || !allowedActions.has(action as LegacyModerationAction)) {
      return res.status(400).json({ message: "Invalid moderation action" });
    }
    if (["policyVersion", "policyAcknowledged", "violationCategory", "severity", "overrideReason", "protective"].some((key) => body[key] != null)) {
      return res.status(409).json({ message: "This server build does not support policy-enforced moderation. Deploy a matching policy-capable server before using this client." });
    }

    const reasonValue = body.reason;
    if (reasonValue != null && typeof reasonValue !== "string") {
      return res.status(400).json({ message: "Reason must be text" });
    }
    const reason = typeof reasonValue === "string" ? reasonValue.trim() : "";
    if (reason.length < 10) return res.status(400).json({ message: "A moderation reason of at least 10 characters is required" });
    if (reason.length > 2000) return res.status(400).json({ message: "Reason must be 2000 characters or fewer" });

    const daysValue = body.durationDays;
    let durationDays: number | null = null;
    if (daysValue != null) {
      durationDays = typeof daysValue === "number" ? daysValue : Number(daysValue);
      if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 90) {
        return res.status(400).json({ message: "Suspension duration must be a whole number from 1 to 90 days" });
      }
    }
    if (action === "suspend" && durationDays == null) {
      return res.status(400).json({ message: "Suspension duration is required" });
    }
    if (action !== "suspend" && durationDays != null) {
      return res.status(400).json({ message: "durationDays is only valid for a suspension" });
    }

    try {
      const result = await moderateLegacyUserInTransaction(
        pool,
        {
          userId,
          adminId,
          action: action as LegacyModerationAction,
          reason,
          durationDays,
        },
        async (client, event) => logAdminAction(
          {
            adminId,
            module: "moderation",
            action: event.action,
            entityType: "user",
            entityId: userId,
            description: event.description,
            metadata: event.metadata,
            ...getAuditRequestDetails(req),
          },
          client,
        ),
      );
      res.json({
        message: "User status updated successfully",
        user: result.user,
        revokedRefreshTokens: result.revokedRefreshTokens,
      });
    } catch (err) {
      if (err instanceof LegacyModerationError) return res.status(err.statusCode).json({ message: err.message });
      console.error("Moderation Error:", err);
      res.status(500).json({ message: "Server error" });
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
