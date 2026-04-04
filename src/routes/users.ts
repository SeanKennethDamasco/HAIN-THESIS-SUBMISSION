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
    profile_image_url AS "profileImageUrl", -- Idagdag itong line na 'to
    deletion_requested_at AS "requestDate",
    GREATEST(0, 30 - EXTRACT(DAY FROM (NOW() - deletion_requested_at))) AS "daysRemaining"
  FROM users 
  WHERE deletion_requested_at IS NOT NULL 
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
       SET deletion_requested_at = NULL 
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
      const existing = await pool.query(
        "SELECT id FROM user_moderation WHERE user_id = $1",
        [userId],
      );

      if (existing.rows.length > 0) {
        // Update existing moderation record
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
        // Create new moderation record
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

      res.json({ message: "User status updated successfully" });
    } catch (err) {
      console.error("Moderation Error:", err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

export default router;
