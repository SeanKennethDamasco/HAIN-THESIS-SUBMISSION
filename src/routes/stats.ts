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
    const result = await pool.query(`
      SELECT 
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE status = 'open') as open,
        COUNT(*) FILTER (WHERE status = 'resolved') as resolved
      FROM reports
    `);

    res.json({
      total: parseInt(result.rows[0].total) || 0,
      open: parseInt(result.rows[0].open) || 0,
      resolved: parseInt(result.rows[0].resolved) || 0,
    });
  } catch (err: any) {
    console.error("DETAILED ERROR IN REPORTS:", err.message);

    res.json({ total: 0, open: 0, resolved: 0 });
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
      const requestedRange = parseInt((req.query.range as string) || "28", 10);
      const days = Math.min(Math.max(requestedRange || 28, 1), 365);

      const result = await pool.query(
        `
      SELECT DATE(last_login_at AT TIME ZONE 'Asia/Manila') as date, 
             COUNT(DISTINCT user_id) as count
      FROM users
      WHERE last_login_at IS NOT NULL
      AND last_login_at >= NOW() - ($1 * INTERVAL '1 day')
      GROUP BY DATE(last_login_at AT TIME ZONE 'Asia/Manila')
      ORDER BY DATE(last_login_at AT TIME ZONE 'Asia/Manila') ASC
    `,
        [days],
      );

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

router.get("/users-list", verifyToken, async (req: Request, res: Response) => {
  try {
    const {
      search = "",
      status = "",
      dateFrom = "",
      dateTo = "",
      page = "1",
      limit = "10",
    } = req.query;
    const currentPage = Math.max(parseInt(page as string, 10) || 1, 1);
    const pageLimit = Math.min(
      Math.max(parseInt(limit as string, 10) || 10, 1),
      100,
    );
    const offset = (currentPage - 1) * pageLimit;

    const params: any[] = [];
    let paramCount = 1;
    let conditions = ["u.deleted_at IS NULL"];

    if (search) {
      conditions.push(
        `(u.first_name ILIKE $${paramCount} OR u.last_name ILIKE $${paramCount} OR u.email ILIKE $${paramCount} OR u.display_name ILIKE $${paramCount})`,
      );
      params.push(`%${search}%`);
      paramCount++;
    }

    if (status) {
      conditions.push(`u.status = $${paramCount}`);
      params.push(status);
      paramCount++;
    }

    if (dateFrom) {
      conditions.push(`u.created_at >= $${paramCount}`);
      params.push(dateFrom);
      paramCount++;
    }
    if (dateTo) {
      conditions.push(`u.created_at <= $${paramCount}`);
      params.push(`${dateTo} 23:59:59`);
      paramCount++;
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;

    const result = await pool.query(
      `
    SELECT 
      u.user_id, 
      u.first_name, 
      u.last_name, 
      u.display_name, 
      u.email,
      u.profile_image_url, 
      COALESCE(u.subscription_tier, 'free') AS subscription_tier, 
      u.created_at, 
      u.last_login_at,
      COALESCE(u.status, 'inactive') AS status,
      um.suspended_until, 
      um.ban_type, 
      um.reason
    FROM users u
    LEFT JOIN user_moderation um ON u.user_id = um.user_id
    ${whereClause}
    ORDER BY u.created_at DESC
    LIMIT $${paramCount} OFFSET $${paramCount + 1}
  `,
      [...params, pageLimit, offset],
    );

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM users u ${whereClause}`,
      params,
    );

    const countsResult = await pool.query(`
      SELECT 
        COUNT(*) FILTER (WHERE status = 'active') as active,
        COUNT(*) FILTER (WHERE status = 'suspended') as suspended,
        COUNT(*) FILTER (WHERE status = 'banned') as banned,
        COUNT(*) FILTER (WHERE status = 'pending_deletion') as pending_deletion,
        COUNT(*) FILTER (WHERE status = 'inactive') as inactive, 
        COUNT(*) as total
      FROM users
      WHERE deleted_at IS NULL
    `);

    res.json({
      users: result.rows,
      total: parseInt(countResult.rows[0].total),
      counts: {
        total: parseInt(countsResult.rows[0].total),
        active: parseInt(countsResult.rows[0].active),
        suspended: parseInt(countsResult.rows[0].suspended),
        banned: parseInt(countsResult.rows[0].banned),
        inactive: parseInt(countsResult.rows[0].inactive),
        pendingDeletion: parseInt(countsResult.rows[0].pending_deletion),
      },
      page: currentPage,
      limit: pageLimit,
      totalPages: Math.max(
        1,
        Math.ceil(parseInt(countResult.rows[0].total) / pageLimit),
      ),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
