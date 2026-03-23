import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";

const router = Router();

router.get("/users", verifyToken, async (req: Request, res: Response) => {
  try {
    const result = await pool.query(
      "SELECT COUNT(*) FROM users WHERE deleted_at IS NULL",
    );
    res.json({ total: parseInt(result.rows[0].count) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/recipes", verifyToken, async (req: Request, res: Response) => {
  try {
    const total = await pool.query("SELECT COUNT(*) FROM recipes");

    res.json({
      total: parseInt(total.rows[0].count),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/reports", verifyToken, async (req: Request, res: Response) => {
  try {
    const total = await pool.query("SELECT COUNT(*) FROM reports");
    const open = await pool.query(
      "SELECT COUNT(*) FROM reports WHERE status = 'open'",
    );
    const resolved = await pool.query(
      "SELECT COUNT(*) FROM reports WHERE status = 'resolved'",
    );

    res.json({
      total: parseInt(total.rows[0].count),
      open: parseInt(open.rows[0].count),
      resolved: parseInt(resolved.rows[0].count),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
