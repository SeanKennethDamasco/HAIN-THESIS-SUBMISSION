import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";

const router = Router();

/**
 * @route   GET /api/users/deletion-queue
 * @desc    Kunin ang listahan ng mga users na nag-request ng account deletion (30-day grace period)
 * @access  Private (Admin Only)
 */
router.get(
  "/deletion-queue",
  verifyToken,
  async (req: Request, res: Response) => {
    try {
      const result = await pool.query(`
      SELECT 
        user_id AS "userId",
        username,
        display_name AS "displayName",
        email,
        profile_image_url AS "profileImageUrl",
        deletion_requested_at AS "requestDate",
        status, -- Idagdag ito
        GREATEST(0, 30 - EXTRACT(DAY FROM (NOW() - deletion_requested_at))) AS "daysRemaining"
      FROM users 
      WHERE status = 'pending_deletion' -- Gamitin ang bagong status column
      AND deleted_at IS NULL
      ORDER BY deletion_requested_at ASC
    `);
      res.json(result.rows);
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
  async (req: Request, res: Response) => {
    const { userId } = req.params;
    try {
      const result = await pool.query(
        `UPDATE users 
       SET deletion_requested_at = NULL, 
           status = 'active' -- I-reset ang status sa active
       WHERE user_id = $1 AND deleted_at IS NULL
       RETURNING user_id`,
        [userId],
      );

      if (result.rowCount === 0) {
        return res
          .status(404)
          .json({ message: "User not found or already deleted" });
      }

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
  async (req: Request, res: Response) => {
    const { userId } = req.params;
    const { action, reason, suspendedUntil, banType } = req.body;
    const adminId = (req as any).user.id;

    try {
      await pool.query("BEGIN");

      // 1. Sync sa user_moderation table
      const existing = await pool.query(
        "SELECT id FROM user_moderation WHERE user_id = $1",
        [userId],
      );

      if (existing.rows.length > 0) {
        await pool.query(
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
        await pool.query(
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

      await pool.query(
        `UPDATE users SET status = $1, is_active = $2 WHERE user_id = $3`,
        [finalStatus, finalStatus === "active", userId],
      );

      await pool.query("COMMIT");
      res.json({ message: "User status updated successfully" });
    } catch (err) {
      await pool.query("ROLLBACK");
      console.error("Moderation Error:", err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

export default router;
