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

router.get("/user-tiers", verifyToken, async (req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT subscription_tier, COUNT(*) 
      FROM users 
      WHERE deleted_at IS NULL
      GROUP BY subscription_tier
    `);

    const tiers = result.rows.reduce((acc: Record<string, number>, row) => {
      acc[row.subscription_tier] = parseInt(row.count);
      return acc;
    }, {});

    res.json({
      free: tiers["free"] || 0,
      premium: tiers["premium"] || 0,
      total: Object.values(tiers).reduce((a, b) => a + b, 0),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/system", verifyToken, async (req: Request, res: Response) => {
  try {
    const dbStart = Date.now();
    await pool.query("SELECT 1");
    const dbResponseTime = Date.now() - dbStart;

    res.json({
      api: { status: "online" },
      database: {
        status: "online",
        responseTime: dbResponseTime,
      },
      activeErrors: 0,
      lastBackup: null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      api: { status: "online" },
      database: { status: "offline", responseTime: null },
      activeErrors: 1,
      lastBackup: null,
    });
  }
});

router.get(
  "/active-users",
  verifyToken,
  async (req: Request, res: Response) => {
    try {
      const { range = "28" } = req.query;

      const result = await pool.query(`
      SELECT DATE(last_login_at AT TIME ZONE 'Asia/Manila') as date, 
             COUNT(DISTINCT user_id) as count
      FROM users
      WHERE last_login_at IS NOT NULL
      AND last_login_at >= NOW() - INTERVAL '${range} days'
      GROUP BY DATE(last_login_at AT TIME ZONE 'Asia/Manila')
      ORDER BY DATE(last_login_at AT TIME ZONE 'Asia/Manila') ASC
    `);

      const days = parseInt(range as string);
      const allDates: { date: string; users: number }[] = [];

      for (let i = days; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const dateStr = d.toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        });
        const isoDate = d.toISOString().split("T")[0];

        const found = result.rows.find((row: any) => {
          const rowDate = new Date(row.date).toISOString().split("T")[0];
          return rowDate === isoDate;
        });

        allDates.push({
          date: dateStr,
          users: found ? parseInt(found.count) : 0,
        });
      }

      const avgDaily = Math.round(
        allDates.reduce((sum, d) => sum + d.users, 0) / allDates.length,
      );

      const peakDaily = Math.max(...allDates.map((d) => d.users));

      res.json({
        data: allDates,
        avgDaily,
        peakDaily,
        total: allDates.reduce((sum, d) => sum + d.users, 0),
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

export default router;
