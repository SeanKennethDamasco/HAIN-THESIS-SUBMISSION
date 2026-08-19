import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { getOptionalAllowedValue, parseBoundedInt, parseDateOnly } from "../security";

const router = Router();
const statsAccess = requireRole(["super_admin", "admin"]);

const userStatuses = new Set(["active", "inactive", "suspended", "banned", "pending_deletion"] as const);
const subscriptionTiers = new Set(["free", "basic", "premium"] as const);
const sortDirections = new Set(["asc", "desc"] as const);

const getLatestBackupOrNull = async () => {
  const tableCheck = await pool.query(
    `SELECT to_regclass('public.settings_backups') AS table_name`,
  );

  if (!tableCheck.rows[0]?.table_name) {
    return null;
  }

  const result = await pool.query(
    `
      SELECT started_at, completed_at, status, notes
      FROM settings_backups
      ORDER BY started_at DESC
      LIMIT 1
    `,
  );

  return result.rows[0] ?? null;
};

const tableExists = async (tableName: string) => {
  const result = await pool.query(
    "SELECT to_regclass($1) IS NOT NULL AS exists",
    [`public.${tableName}`],
  );
  return Boolean(result.rows[0]?.exists);
};

router.get("/users", verifyToken, statsAccess, async (req: Request, res: Response) => {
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

router.get("/recipes", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT
        (SELECT COUNT(*)::int FROM recipes) AS total,
        (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) = 'PENDING' AND post_type = 'recipe') AS pending,
        (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) = 'REJECTED' AND post_type = 'recipe') AS rejected,
        (SELECT COUNT(*)::int FROM posts WHERE UPPER(status::text) = 'REVISION' AND post_type = 'recipe') AS revision
    `);

    res.json({
      total: Number(result.rows[0]?.total ?? 0),
      pending: Number(result.rows[0]?.pending ?? 0),
      rejected: Number(result.rows[0]?.rejected ?? 0),
      revision: Number(result.rows[0]?.revision ?? 0),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/reports", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const result = await pool.query(`
      SELECT 
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE status = 'pending') as pending,
        COUNT(*) FILTER (WHERE status = 'under_review') as under_review,
        COUNT(*) FILTER (WHERE status = 'resolved') as resolved
      FROM reports
    `);

    const pending = parseInt(result.rows[0].pending) || 0;
    const underReview = parseInt(result.rows[0].under_review) || 0;

    res.json({
      total: parseInt(result.rows[0].total) || 0,
      open: pending + underReview,
      pending,
      underReview,
      resolved: parseInt(result.rows[0].resolved) || 0,
    });
  } catch (err: any) {
    console.error("DETAILED ERROR IN REPORTS:", err.message);

    res.json({ total: 0, open: 0, pending: 0, underReview: 0, resolved: 0 });
  }
});

router.get("/user-tiers", verifyToken, statsAccess, async (req: Request, res: Response) => {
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

router.get("/dashboard-export-months", verifyToken, statsAccess, async (_req: Request, res: Response) => {
  try {
    const sources: string[] = [];

    if (await tableExists("users")) {
      sources.push("SELECT created_at::timestamptz AS occurred_at FROM users WHERE created_at IS NOT NULL");
    }
    if (await tableExists("posts")) {
      sources.push("SELECT created_at::timestamptz AS occurred_at FROM posts WHERE created_at IS NOT NULL");
    }
    if (await tableExists("recipes")) {
      sources.push("SELECT created_at::timestamptz AS occurred_at FROM recipes WHERE created_at IS NOT NULL");
    }
    if (await tableExists("reports")) {
      sources.push("SELECT created_at::timestamptz AS occurred_at FROM reports WHERE created_at IS NOT NULL");
    }
    if (await tableExists("daily_active_users")) {
      sources.push("SELECT activity_date::timestamptz AS occurred_at FROM daily_active_users WHERE activity_date IS NOT NULL");
    }
    if (await tableExists("system_diagnostics")) {
      sources.push("SELECT logged_at::timestamptz AS occurred_at FROM system_diagnostics WHERE logged_at IS NOT NULL");
    }

    if (sources.length === 0) {
      return res.json({ months: [] });
    }

    const result = await pool.query(
      `
        SELECT
          TO_CHAR(DATE_TRUNC('month', occurred_at), 'YYYY-MM') AS value,
          TO_CHAR(DATE_TRUNC('month', occurred_at), 'FMMonth, YYYY') AS label,
          COUNT(*)::int AS count
        FROM (${sources.join(" UNION ALL ")}) dashboard_events
        GROUP BY DATE_TRUNC('month', occurred_at)
        ORDER BY DATE_TRUNC('month', occurred_at) DESC
      `,
    );

    res.json({ months: result.rows });
  } catch (err) {
    console.error("Error fetching dashboard export months:", err);
    res.status(500).json({ message: "Failed to fetch dashboard export months" });
  }
});

router.get("/dashboard-export", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const startDate = typeof req.query.startDate === "string" ? req.query.startDate : "";
    const endDate = typeof req.query.endDate === "string" ? req.query.endDate : "";
    const hasDateRange = Boolean(startDate && endDate);
    const dateParams = hasDateRange
      ? [`${startDate}T00:00:00.000Z`, `${endDate}T23:59:59.999Z`]
      : [];
    const dateFilter = (column: string) =>
      hasDateRange ? `AND ${column} >= $1::timestamptz AND ${column} <= $2::timestamptz` : "";
    const dateWhere = (column: string, baseCondition = "TRUE") =>
      `WHERE ${baseCondition} ${dateFilter(column)}`;

    const [
      usersResult,
      recipesResult,
      reportsResult,
      tiersResult,
      latestBackup,
    ] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS total
         FROM users
         ${dateWhere("created_at", "deleted_at IS NULL")}`,
        dateParams,
      ),
      pool.query(`
        SELECT
          (SELECT COUNT(*)::int FROM recipes ${dateWhere("created_at")}) AS total,
          (SELECT COUNT(*)::int FROM posts ${dateWhere("created_at", "UPPER(status::text) = 'PENDING' AND post_type = 'recipe'")}) AS pending,
          (SELECT COUNT(*)::int FROM posts ${dateWhere("created_at", "UPPER(status::text) = 'REJECTED' AND post_type = 'recipe'")}) AS rejected,
          (SELECT COUNT(*)::int FROM posts ${dateWhere("created_at", "UPPER(status::text) = 'REVISION' AND post_type = 'recipe'")}) AS revision
      `, dateParams),
      pool.query(`
        SELECT 
          COUNT(*)::int as total,
          COUNT(*) FILTER (WHERE status = 'pending')::int as pending,
          COUNT(*) FILTER (WHERE status = 'under_review')::int as under_review,
          COUNT(*) FILTER (WHERE status = 'resolved')::int as resolved,
          COUNT(*) FILTER (
            WHERE status IN ('pending', 'under_review')
            AND priority = 'high'
          )::int AS high_priority
        FROM reports
        ${hasDateRange ? "WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz" : ""}
      `, dateParams),
      pool.query(`
        SELECT subscription_tier, COUNT(*)::int AS count
        FROM users
        ${dateWhere("created_at", "deleted_at IS NULL")}
        GROUP BY subscription_tier
      `, dateParams),
      getLatestBackupOrNull(),
    ]);

    const dbStart = Date.now();
    await pool.query("SELECT 1");
    const dbResponseTime = Date.now() - dbStart;

    const pendingReports = Number(reportsResult.rows[0]?.pending ?? 0);
    const underReviewReports = Number(reportsResult.rows[0]?.under_review ?? 0);
    const resolvedReports = Number(reportsResult.rows[0]?.resolved ?? 0);
    const highPriorityReports = Number(reportsResult.rows[0]?.high_priority ?? 0);
    const lastBackup = latestBackup?.started_at ? String(latestBackup.started_at) : null;
    const backupAgeHours = lastBackup
      ? (Date.now() - new Date(lastBackup).getTime()) / (1000 * 60 * 60)
      : null;
    const backupState = String(latestBackup?.status ?? "").toLowerCase();
    const backupWarning =
      !lastBackup ||
      backupState === "failed" ||
      backupState === "error" ||
      (backupAgeHours !== null && backupAgeHours > 24);
    const performanceWarning = dbResponseTime >= 1000;
    const criticalAlerts =
      backupState === "failed" || backupState === "error" ? 1 : 0;
    const warningAlerts =
      (backupWarning ? 1 : 0) +
      (performanceWarning ? 1 : 0);
    const health =
      criticalAlerts > 0 ? "critical" : warningAlerts > 0 ? "warning" : "operational";

    const tierMap = tiersResult.rows.reduce(
      (acc: Record<string, number>, row) => {
        acc[String(row.subscription_tier)] = Number(row.count) || 0;
        return acc;
      },
      {},
    );

    const activeUsersResult = hasDateRange
      ? await pool.query(
        `
          SELECT COUNT(DISTINCT user_id)::int AS unique_users,
                 COUNT(*)::int AS activity_count,
                 COALESCE(MAX(daily_count), 0)::int AS peak_daily
          FROM (
            SELECT activity_date, user_id, COUNT(*) OVER (PARTITION BY activity_date)::int AS daily_count
            FROM daily_active_users
            WHERE activity_date >= $1::date AND activity_date <= $2::date
          ) activity
        `,
        [startDate, endDate],
      )
      : await pool.query(
        `
        WITH date_series AS (
          SELECT generate_series(
            (NOW() AT TIME ZONE 'Asia/Manila')::date - (28 - 1),
            (NOW() AT TIME ZONE 'Asia/Manila')::date,
            INTERVAL '1 day'
          )::date AS activity_date
        ),
        daily_counts AS (
          SELECT
            activity_date,
            COUNT(DISTINCT user_id)::int AS active_users
          FROM daily_active_users
          WHERE activity_date >= (NOW() AT TIME ZONE 'Asia/Manila')::date - (28 - 1)
          GROUP BY activity_date
        )
        SELECT COALESCE(dc.active_users, 0)::int AS active_users
        FROM date_series ds
        LEFT JOIN daily_counts dc ON dc.activity_date = ds.activity_date
        ORDER BY ds.activity_date ASC
      `,
      );

    const activeUserValues = hasDateRange
      ? [Number(activeUsersResult.rows[0]?.unique_users ?? 0)]
      : activeUsersResult.rows.map((row) => Number(row.active_users) || 0);
    const activeUsersTotal = hasDateRange
      ? Number(activeUsersResult.rows[0]?.unique_users ?? 0)
      : activeUserValues.reduce((sum, value) => sum + value, 0);
    const rangeDayCount = hasDateRange
      ? Math.max(
        1,
        Math.round(
          (new Date(`${endDate}T00:00:00.000Z`).getTime() -
            new Date(`${startDate}T00:00:00.000Z`).getTime()) /
            (1000 * 60 * 60 * 24),
        ) + 1,
      )
      : activeUserValues.length;
    const activeUsersAvgDaily =
      hasDateRange
        ? Math.round(Number(activeUsersResult.rows[0]?.activity_count ?? 0) / rangeDayCount)
        : activeUserValues.length > 0
          ? Math.round(activeUsersTotal / activeUserValues.length)
          : 0;
    const activeUsersPeakDaily =
      hasDateRange
        ? Number(activeUsersResult.rows[0]?.peak_daily ?? 0)
        : activeUserValues.length > 0 ? Math.max(...activeUserValues) : 0;

    const rows = [
      { category: "Users", metric: "Total Registered Users", value: String(Number(usersResult.rows[0]?.total ?? 0)) },
      { category: "Recipes", metric: "Published Recipes", value: String(Number(recipesResult.rows[0]?.total ?? 0)) },
      { category: "Recipes", metric: "Pending Recipe Posts", value: String(Number(recipesResult.rows[0]?.pending ?? 0)) },
      { category: "Recipes", metric: "Rejected Recipe Posts", value: String(Number(recipesResult.rows[0]?.rejected ?? 0)) },
      { category: "Recipes", metric: "Revision Requested Recipes", value: String(Number(recipesResult.rows[0]?.revision ?? 0)) },
      { category: "Reports", metric: "Open Reports", value: String(pendingReports + underReviewReports) },
      { category: "Reports", metric: "Pending Reports", value: String(pendingReports) },
      { category: "Reports", metric: "Reports Under Review", value: String(underReviewReports) },
      { category: "Reports", metric: "Resolved Reports", value: String(resolvedReports) },
      { category: "Reports", metric: "High Priority Reports", value: String(highPriorityReports) },
      { category: "Users", metric: "Free Tier Users", value: String(tierMap.free || 0) },
      { category: "Users", metric: "Premium Tier Users", value: String(tierMap.premium || 0) },
      { category: "System", metric: "System Health", value: health },
      { category: "System", metric: "Database Response Time", value: `${dbResponseTime} ms` },
      { category: "System", metric: "Critical Alerts", value: String(criticalAlerts) },
      { category: "System", metric: "Warning Alerts", value: String(warningAlerts) },
      { category: "System", metric: "Last Backup", value: lastBackup ?? "No backup recorded" },
      { category: "System", metric: "Last Backup Status", value: latestBackup?.status ?? "unknown" },
      { category: "Engagement", metric: "Active Users (Last 28 Days)", value: String(activeUsersTotal) },
      { category: "Engagement", metric: "Average Daily Active Users", value: String(activeUsersAvgDaily) },
      { category: "Engagement", metric: "Peak Daily Active Users", value: String(activeUsersPeakDaily) },
    ];

    res.json({
      exportedAt: new Date().toISOString(),
      rows,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Failed to build dashboard export" });
  }
});

router.get("/system", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const dbStart = Date.now();
    await pool.query("SELECT 1");
    const dbResponseTime = Date.now() - dbStart;

    const latestBackup = await getLatestBackupOrNull();

    const lastBackup = latestBackup?.started_at
      ? String(latestBackup.started_at)
      : null;
    const backupAgeHours = lastBackup
      ? (Date.now() - new Date(lastBackup).getTime()) / (1000 * 60 * 60)
      : null;
    const backupState = String(latestBackup?.status ?? "").toLowerCase();
    const backupWarning =
      !lastBackup ||
      backupState === "failed" ||
      backupState === "error" ||
      (backupAgeHours !== null && backupAgeHours > 24);
    const performanceWarning = dbResponseTime >= 1000;

    const criticalAlerts =
      backupState === "failed" || backupState === "error" ? 1 : 0;
    const warningAlerts =
      (backupWarning ? 1 : 0) +
      (performanceWarning ? 1 : 0);

    const health =
      criticalAlerts > 0 ? "critical" : warningAlerts > 0 ? "warning" : "operational";

    res.json({
      api: { status: "online" },
      database: {
        status: "online",
        responseTime: dbResponseTime,
      },
      health,
      activeErrors: criticalAlerts,
      warningAlerts,
      criticalAlerts,
      pendingReports: 0,
      underReviewReports: 0,
      highPriorityReports: 0,
      backupWarning,
      performanceWarning,
      lastBackup,
      lastBackupStatus: latestBackup?.status ?? null,
      lastBackupNotes: latestBackup?.notes ?? null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      api: { status: "online" },
      database: { status: "offline", responseTime: null },
      health: "critical",
      activeErrors: 1,
      warningAlerts: 0,
      criticalAlerts: 1,
      pendingReports: 0,
      underReviewReports: 0,
      highPriorityReports: 0,
      lastBackup: null,
      lastBackupStatus: null,
      lastBackupNotes: null,
    });
  }
});

router.get(
  "/active-users",
  verifyToken,
  statsAccess,
  async (req: Request, res: Response) => {
    try {
      const requestedRange = parseInt((req.query.range as string) || "28", 10);
      const days = Math.min(Math.max(requestedRange || 28, 1), 365);

      const result = await pool.query(
        `
        WITH date_series AS (
          SELECT generate_series(
            (NOW() AT TIME ZONE 'Asia/Manila')::date - ($1::int - 1),
            (NOW() AT TIME ZONE 'Asia/Manila')::date,
            INTERVAL '1 day'
          )::date AS activity_date
        ),
        daily_counts AS (
          SELECT
            activity_date,
            COUNT(DISTINCT user_id)::int AS active_users
          FROM daily_active_users
          WHERE activity_date >= (NOW() AT TIME ZONE 'Asia/Manila')::date - ($1::int - 1)
          GROUP BY activity_date
        )
        SELECT
          ds.activity_date,
          TO_CHAR(ds.activity_date, 'Mon DD') AS label,
          COALESCE(dc.active_users, 0)::int AS active_users
        FROM date_series ds
        LEFT JOIN daily_counts dc ON dc.activity_date = ds.activity_date
        ORDER BY ds.activity_date ASC
      `,
        [days],
      );

      const uniqueUsersResult = await pool.query(
        `
          SELECT COUNT(DISTINCT user_id)::int AS unique_users
          FROM daily_active_users
          WHERE activity_date >= (NOW() AT TIME ZONE 'Asia/Manila')::date - ($1::int - 1)
        `,
        [days],
      );

      const allDates: { date: string; users: number }[] = result.rows.map(
        (row) => ({
          date: row.label,
          users: Number(row.active_users) || 0,
        }),
      );

      const avgDaily = Math.round(
        allDates.reduce((sum, d) => sum + d.users, 0) / allDates.length,
      );

      const peakDaily = Math.max(...allDates.map((d) => d.users));

      res.json({
        data: allDates,
        avgDaily,
        peakDaily,
        total: allDates.reduce((sum, d) => sum + d.users, 0),
        totalDailyActivity: allDates.reduce((sum, d) => sum + d.users, 0),
        uniqueUsers: Number(uniqueUsersResult.rows[0]?.unique_users ?? 0),
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

router.post(
  "/active-users/track",
  verifyToken,
  statsAccess,
  async (req: Request, res: Response) => {
    const authUser = (req as any).user || {};
    const userId =
      authUser.user_id || authUser.userId || authUser.sub || authUser.id;

    if (!userId) {
      return res.status(400).json({ message: "Missing authenticated user id" });
    }

    try {
      const userResult = await pool.query(
        "SELECT user_id FROM users WHERE user_id = $1 AND deleted_at IS NULL",
        [userId],
      );

      if (userResult.rowCount === 0) {
        return res.status(404).json({ message: "User not found" });
      }

      await pool.query(
        `
        INSERT INTO daily_active_users (user_id, activity_date)
        VALUES ($1, (NOW() AT TIME ZONE 'Asia/Manila')::date)
        ON CONFLICT (user_id, activity_date)
        DO UPDATE SET last_seen_at = NOW()
      `,
        [userId],
      );

      res.json({ ok: true });
    } catch (err) {
      console.error(err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

router.get("/users-list", verifyToken, statsAccess, async (req: Request, res: Response) => {
  try {
    const {
      search = "",
      status = "",
      tier = "",
      tierSort = "",
      dateFrom = "",
      dateTo = "",
      page = "1",
      limit = "10",
    } = req.query;
    const currentPage = parseBoundedInt(page, 1, 1, 10_000);
    const pageLimit = parseBoundedInt(limit, 10, 1, 100);
    const offset = (currentPage - 1) * pageLimit;

    const params: any[] = [];
    let paramCount = 1;
    let conditions = ["u.deleted_at IS NULL"];
    const normalizedTierSort = getOptionalAllowedValue(tierSort, sortDirections);
    const normalizedStatus = getOptionalAllowedValue(status, userStatuses);
    const normalizedTier = getOptionalAllowedValue(tier, subscriptionTiers);
    const normalizedDateFrom = parseDateOnly(dateFrom);
    const normalizedDateTo = parseDateOnly(dateTo);

    if (
      normalizedTierSort === null ||
      normalizedStatus === null ||
      normalizedTier === null ||
      normalizedDateFrom === null ||
      normalizedDateTo === null
    ) {
      return res.status(400).json({ message: "Invalid users-list filter" });
    }

    const orderBy =
      normalizedTierSort === "asc" || normalizedTierSort === "desc"
        ? `ORDER BY CASE LOWER(COALESCE(u.subscription_tier, 'free'))
             WHEN 'free' THEN 1
             WHEN 'basic' THEN 2
             WHEN 'premium' THEN 3
             ELSE 4
           END ${normalizedTierSort === "desc" ? "DESC" : "ASC"}, u.created_at DESC`
        : "ORDER BY u.created_at DESC";

    if (search) {
      conditions.push(
        `(u.first_name ILIKE $${paramCount} OR u.last_name ILIKE $${paramCount} OR u.email ILIKE $${paramCount} OR u.display_name ILIKE $${paramCount})`,
      );
      params.push(`%${search}%`);
      paramCount++;
    }

    if (normalizedStatus) {
      conditions.push(`u.status = $${paramCount}`);
      params.push(normalizedStatus);
      paramCount++;
    }

    if (normalizedTier) {
      conditions.push(`LOWER(COALESCE(u.subscription_tier, 'free')) = $${paramCount}`);
      params.push(normalizedTier);
      paramCount++;
    }

    if (normalizedDateFrom) {
      conditions.push(`u.created_at >= $${paramCount}`);
      params.push(`${normalizedDateFrom}T00:00:00.000Z`);
      paramCount++;
    }
    if (normalizedDateTo) {
      conditions.push(`u.created_at <= $${paramCount}`);
      params.push(`${normalizedDateTo}T23:59:59.999Z`);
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
    ${orderBy}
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
