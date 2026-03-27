import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";

const router = Router();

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
        // Update existing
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

      res.json({ message: "User status updated successfully" });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

export default router;
