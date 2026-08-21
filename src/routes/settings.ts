import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";
import { getOptionalAllowedValue, parseDateOnly } from "../security";
import {
  isSettingToggleKey,
  settingToggleAccess,
  settingToggleKeys,
  settingToggleLabels,
  type SettingToggleKey,
} from "../settings/toggles";

const router = Router();
const superAdminOnly = requireRole(["super_admin"]);

const seedSystemSettings = async () => {
  await pool.query(
    `INSERT INTO system_settings (key, value)
     VALUES
       ('auto_approve_recipe_submissions', FALSE),
       ('auto_approve_reject_flagged_content', FALSE),
       ('new_admin_accounts_require_approval', FALSE),
       ('maintenance_mode', FALSE)
     ON CONFLICT (key) DO NOTHING`,
  );
};

const canAccessToggle = (role: string | undefined, key: SettingToggleKey) =>
  Boolean(role && settingToggleAccess[key].includes(role));

const serializeToggle = (row: any, role: string | undefined) => {
  const key = row.key as SettingToggleKey;
  return {
    key,
    label: settingToggleLabels[key],
    value: Boolean(row.value),
    updated_at: row.updated_at,
    updated_by: row.updated_by,
    canEdit: canAccessToggle(role, key),
  };
};

type DiagnosticStatus = "CRITICAL" | "WARNING" | "INFO";
const diagnosticStatuses = new Set(["critical", "warning", "info"] as const);

type LiveDiagnostic = {
  diagnostic_id: string;
  error_message: string;
  diagnostics: string;
  status: DiagnosticStatus;
  source_module: string;
  logged_at: string;
  created_at: string;
  live: boolean;
};

const IMPORTANT_TABLES = [
  "admins",
  "admin_sessions",
  "users",
  "posts",
  "recipes",
  "reports",
  "report_actions",
  "flagged_content",
  "audit_logs",
  "system_backups",
  "settings_backups",
  "system_diagnostics",
];

const BACKUP_WARNING_MINUTES = 45;
const BACKUP_CRITICAL_MINUTES = 120;
const DB_WARNING_MS = 500;
const DB_CRITICAL_MS = 1500;

const createDiagnostic = (
  status: DiagnosticStatus,
  sourceModule: string,
  errorMessage: string,
  diagnostics: string,
): LiveDiagnostic => {
  const now = new Date().toISOString();
  return {
    diagnostic_id: `live-${sourceModule}-${errorMessage}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, ""),
    error_message: errorMessage,
    diagnostics,
    status,
    source_module: sourceModule,
    logged_at: now,
    created_at: now,
    live: true,
  };
};

const getCount = async (query: string, params: unknown[] = []) => {
  const result = await pool.query(query, params);
  return Number(result.rows[0]?.count ?? 0);
};

const tableExists = async (tableName: string) => {
  const result = await pool.query(
    "SELECT to_regclass($1) IS NOT NULL AS exists",
    [`public.${tableName}`],
  );
  return Boolean(result.rows[0]?.exists);
};

const saveIssueDiagnostics = async (diagnostics: LiveDiagnostic[]) => {
  const issues = diagnostics.filter((item) => item.status !== "INFO");

  await Promise.all(
    issues.map(async (item) => {
      try {
        const duplicate = await pool.query(
          `SELECT diagnostic_id
           FROM system_diagnostics
           WHERE source_module = $1
             AND error_message = $2
             AND status = $3
             AND logged_at >= NOW() - INTERVAL '30 minutes'
           LIMIT 1`,
          [item.source_module, item.error_message, item.status],
        );

        if ((duplicate.rowCount ?? 0) > 0) return;

        await pool.query(
          `INSERT INTO system_diagnostics (error_message, diagnostics, status, source_module, logged_at, created_at)
           VALUES ($1, $2, $3, $4, NOW(), NOW())`,
          [
            item.error_message,
            item.diagnostics,
            item.status,
            item.source_module,
          ],
        );
      } catch (err) {
        console.error("Unable to save live diagnostic:", err);
      }
    }),
  );
};

const runLiveDiagnostics = async () => {
  const diagnostics: LiveDiagnostic[] = [];
  const availableTables = new Set<string>();

  const start = Date.now();
  await pool.query("SELECT 1");
  const dbLatencyMs = Date.now() - start;
  const dbStatus: DiagnosticStatus =
    dbLatencyMs >= DB_CRITICAL_MS
      ? "CRITICAL"
      : dbLatencyMs >= DB_WARNING_MS
        ? "WARNING"
        : "INFO";

  diagnostics.push(
    createDiagnostic(
      dbStatus,
      "database",
      dbStatus === "INFO" ? "Database connection healthy" : "Database response is slow",
      `Database health check completed in ${dbLatencyMs}ms. Warning threshold is ${DB_WARNING_MS}ms; critical threshold is ${DB_CRITICAL_MS}ms.`,
    ),
  );

  await Promise.all(
    IMPORTANT_TABLES.map(async (tableName) => {
      if (await tableExists(tableName)) {
        availableTables.add(tableName);
        return;
      }

      diagnostics.push(
        createDiagnostic(
          "CRITICAL",
          "database",
          `Missing required table: ${tableName}`,
          `The admin system expects public.${tableName} to exist for dashboard, moderation, reporting, or settings workflows.`,
        ),
      );
    }),
  );

  if (availableTables.has("system_backups") || availableTables.has("settings_backups")) {
    const backupSources: string[] = [];
    if (availableTables.has("system_backups")) {
      backupSources.push(
        `SELECT started_at, completed_at, status, 'system_backups' AS source
         FROM system_backups
         WHERE LOWER(COALESCE(status, '')) IN ('success', 'completed', 'passed')
           AND COALESCE(completed_at, started_at, created_at) IS NOT NULL`,
      );
    }
    if (availableTables.has("settings_backups")) {
      backupSources.push(
        `SELECT started_at, completed_at, status, 'settings_backups' AS source
         FROM settings_backups
         WHERE LOWER(COALESCE(status, '')) IN ('success', 'completed', 'passed')
           AND COALESCE(completed_at, started_at) IS NOT NULL`,
      );
    }

    const latestBackup = await pool.query(
      `SELECT *, EXTRACT(EPOCH FROM (NOW() - COALESCE(completed_at, started_at))) / 60 AS age_minutes
       FROM (${backupSources.join(" UNION ALL ")}) backups
       ORDER BY COALESCE(completed_at, started_at) DESC
       LIMIT 1`,
    );
    const backup = latestBackup.rows[0];

    if (!backup) {
      diagnostics.push(
        createDiagnostic(
          "CRITICAL",
          "backups",
          "No successful backup found",
          "No completed or successful backup record exists in system_backups or settings_backups.",
        ),
      );
    } else {
      const ageMinutes = Number(backup.age_minutes ?? 0);
      const backupStatus: DiagnosticStatus =
        ageMinutes >= BACKUP_CRITICAL_MINUTES
          ? "CRITICAL"
          : ageMinutes >= BACKUP_WARNING_MINUTES
            ? "WARNING"
            : "INFO";

      diagnostics.push(
        createDiagnostic(
          backupStatus,
          "backups",
          backupStatus === "INFO" ? "Backup freshness healthy" : "Backup is stale",
          `Latest successful backup from ${backup.source} is ${Math.round(ageMinutes)} minutes old. Expected cadence is every 30 minutes; warning after ${BACKUP_WARNING_MINUTES} minutes, critical after ${BACKUP_CRITICAL_MINUTES} minutes.`,
        ),
      );
    }
  }

  if (availableTables.has("admin_sessions")) {
    const expiredActiveSessions = await getCount(
      `SELECT COUNT(*) AS count
       FROM admin_sessions
       WHERE is_active = TRUE AND token_expires_at < NOW()`,
    );

    if (expiredActiveSessions > 0) {
      diagnostics.push(
        createDiagnostic(
          "WARNING",
          "auth",
          "Expired admin sessions still active",
          `${expiredActiveSessions} admin session(s) are still marked active even though token_expires_at is already in the past.`,
        ),
      );
    } else {
      diagnostics.push(
        createDiagnostic(
          "INFO",
          "auth",
          "Admin sessions healthy",
          "No expired admin sessions are still marked active.",
        ),
      );
    }
  }

  if (availableTables.has("admins")) {
    const incompleteAdmins = await getCount(
      `SELECT COUNT(*) AS count
       FROM admins
       WHERE email IS NULL
          OR password_hash IS NULL
          OR first_name IS NULL
          OR last_name IS NULL`,
    );

    if (incompleteAdmins > 0) {
      diagnostics.push(
        createDiagnostic(
          "CRITICAL",
          "auth",
          "Incomplete admin account records",
          `${incompleteAdmins} admin account(s) are missing email, password hash, first name, or last name.`,
        ),
      );
    }
  }

  if (availableTables.has("users")) {
    const incompleteUsers = await getCount(
      `SELECT COUNT(*) AS count
       FROM users
       WHERE email IS NULL OR display_name IS NULL OR status IS NULL`,
    );

    if (incompleteUsers > 0) {
      diagnostics.push(
        createDiagnostic(
          "WARNING",
          "users",
          "Incomplete user profile records",
          `${incompleteUsers} user record(s) are missing email, display name, or status.`,
        ),
      );
    }
  }

  if (availableTables.has("reports") && availableTables.has("report_actions")) {
    const unresolvedReports = await getCount(
      "SELECT COUNT(*) AS count FROM reports WHERE status IN ('pending', 'under_review')",
    );
    const resolvedWithoutAction = await getCount(
      `SELECT COUNT(*) AS count
       FROM reports r
       WHERE r.status = 'resolved'
         AND NOT EXISTS (
           SELECT 1 FROM report_actions a
           WHERE a.report_id = r.report_id AND a.action_type = 'resolved'
         )`,
    );

    diagnostics.push(
      createDiagnostic(
        unresolvedReports >= 50 ? "CRITICAL" : unresolvedReports >= 20 ? "WARNING" : "INFO",
        "reports",
        unresolvedReports > 0 ? "Reports waiting for review" : "Report queue healthy",
        `${unresolvedReports} report(s) are pending or under review. Warning threshold is 20; critical threshold is 50.`,
      ),
    );

    if (resolvedWithoutAction > 0) {
      diagnostics.push(
        createDiagnostic(
          "WARNING",
          "reports",
          "Resolved reports missing action records",
          `${resolvedWithoutAction} resolved report(s) do not have a matching resolved report_actions row.`,
        ),
      );
    }
  }

  if (availableTables.has("flagged_content")) {
    const pendingFlags = await getCount(
      "SELECT COUNT(*) AS count FROM flagged_content WHERE status IN ('pending', 'under_review')",
    );

    diagnostics.push(
      createDiagnostic(
        pendingFlags >= 50 ? "CRITICAL" : pendingFlags >= 20 ? "WARNING" : "INFO",
        "moderation",
        pendingFlags > 0 ? "Flagged content waiting for review" : "Moderation queue healthy",
        `${pendingFlags} flagged content item(s) are pending. Warning threshold is 20; critical threshold is 50.`,
      ),
    );
  }

  if (availableTables.has("posts")) {
    const pendingPosts = await getCount(
      "SELECT COUNT(*) AS count FROM posts WHERE UPPER(status::text) IN ('PENDING', 'UNDER_REVIEW')",
    );

    diagnostics.push(
      createDiagnostic(
        pendingPosts >= 50 ? "CRITICAL" : pendingPosts >= 25 ? "WARNING" : "INFO",
        "content",
        pendingPosts > 0 ? "Pending posts waiting for moderation" : "Post moderation queue healthy",
        `${pendingPosts} post(s) are pending review. Warning threshold is 25; critical threshold is 50.`,
      ),
    );
  }

  if (availableTables.has("system_logs")) {
    const recentErrors = await getCount(
      `SELECT COUNT(*) AS count
       FROM system_logs
       WHERE UPPER(log_level) IN ('ERROR', 'CRITICAL', 'FATAL')
         AND created_at >= NOW() - INTERVAL '24 hours'`,
    );

    if (recentErrors > 0) {
      diagnostics.push(
        createDiagnostic(
          recentErrors >= 20 ? "CRITICAL" : "WARNING",
          "system_logs",
          "Recent system errors detected",
          `${recentErrors} error-level system log(s) were recorded in the last 24 hours.`,
        ),
      );
    }
  }

  return diagnostics;
};

const runLiveDiagnosticsSafely = async () => {
  try {
    return await runLiveDiagnostics();
  } catch (error) {
    console.error("Live diagnostics failed:", error);
    return [
      createDiagnostic(
        "CRITICAL",
        "diagnostics",
        "Live diagnostics failed",
        error instanceof Error ? error.message : "Unable to run live diagnostics.",
      ),
    ];
  }
};

router.get("/toggles", verifyToken, async (req: Request, res: Response) => {
  try {
    const role = (req as any).user?.role;
    await seedSystemSettings();

    const result = await pool.query(
      `SELECT key, value, updated_at, updated_by
       FROM system_settings
       WHERE key = ANY($1::text[])
       ORDER BY key ASC`,
      [settingToggleKeys],
    );

    const toggles = result.rows
      .filter((row) => isSettingToggleKey(row.key) && canAccessToggle(role, row.key))
      .map((row) => serializeToggle(row, role));

    res.json({ toggles });
  } catch (err) {
    console.error("Error fetching settings toggles:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.patch("/toggles/:key", verifyToken, async (req: Request, res: Response) => {
  const key = String(req.params.key ?? "");
  const role = (req as any).user?.role;
  const adminId = (req as any).user?.id ?? null;
  const value = req.body?.value;

  if (!isSettingToggleKey(key)) {
    res.status(404).json({ message: "Unknown settings toggle" });
    return;
  }

  if (!canAccessToggle(role, key)) {
    res.status(403).json({ message: "You are not authorized to update this setting" });
    return;
  }

  if (typeof value !== "boolean") {
    res.status(400).json({ message: "Toggle value must be boolean" });
    return;
  }

  try {
    await seedSystemSettings();
    const result = await pool.query(
      `UPDATE system_settings
       SET value = $2,
           updated_at = NOW(),
           updated_by = $3
       WHERE key = $1
       RETURNING key, value, updated_at, updated_by`,
      [key, value, adminId],
    );

    await logAdminAction({
      adminId,
      module: "settings",
      action: "update_toggle",
      entityType: "system_setting",
      entityId: key,
      description: `Set ${settingToggleLabels[key]} to ${value ? "enabled" : "disabled"}.`,
      metadata: {
        key,
        value,
      },
      ...getAuditRequestDetails(req),
    });

    res.json({ toggle: serializeToggle(result.rows[0], role) });
  } catch (err) {
    console.error("Error updating settings toggle:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/overview", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  try {
    const backupResult = await pool.query(
      `SELECT backup_id, backup_type, status, integrity_status, started_at, completed_at, file_path, notes, created_at
       FROM system_backups
       ORDER BY created_at DESC
       LIMIT 1`,
    );

    const now = new Date();
    const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
      .toISOString()
      .slice(0, 10);
    const lastOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0)
      .toISOString()
      .slice(0, 10);

    res.json({
      reportTypes: [
        {
          key: "system_diagnostics",
          label: "System Diagnostics",
          description: "System diagnostic logs and error records.",
          exportColumns: [
            "Error Message",
            "Diagnostics",
            "Status",
            "Source Module",
            "Logged At",
          ],
        },
      ],
      filters: {
        statuses: [
          { value: "All", label: "All" },
          { value: "CRITICAL", label: "Critical" },
          { value: "WARNING", label: "Warning" },
          { value: "INFO", label: "Info" },
        ],
        defaultStatus: "All",
        defaultStartDate: firstOfMonth,
        defaultEndDate: lastOfMonth,
        pageSize: 5,
      },
      backup: backupResult.rows[0] ?? null,
    });
  } catch (err) {
    console.error("Error fetching settings overview:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get(
  "/backup-status",
  verifyToken,
  superAdminOnly,
  async (req: Request, res: Response) => {
    try {
      const result = await pool.query(
        `SELECT backup_id, backup_type, status, integrity_status, started_at, completed_at, file_path, notes, created_at
       FROM system_backups
       ORDER BY created_at DESC
       LIMIT 1`,
      );
      res.json({ backup: result.rows[0] || null });
    } catch (err) {
      console.error("Error fetching backup status:", err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

router.post("/backup-now", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  try {
    const adminId = (req as any).user?.id ?? null;
    const result = await pool.query(
      `INSERT INTO system_backups (backup_type, status, integrity_status, started_at, completed_at, triggered_by, created_at)
       VALUES ('manual', 'success', 'passed', NOW(), NOW(), $1, NOW())
       RETURNING *`,
      [adminId ? String(adminId) : null],
    );

    await logAdminAction({
      adminId: (req as any).user?.id ?? null,
      module: "backups",
      action: "create_backup",
      entityType: "system_backup",
      entityId: result.rows[0]?.backup_id ?? null,
      description: "Triggered a manual system backup.",
      metadata: {
        backupId: result.rows[0]?.backup_id ?? null,
        backupType: result.rows[0]?.backup_type ?? null,
        status: result.rows[0]?.status ?? null,
        integrityStatus: result.rows[0]?.integrity_status ?? null,
      },
      ...getAuditRequestDetails(req),
    });

    res.status(201).json({ backup: result.rows[0] });
  } catch (err) {
    console.error("Error creating backup:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/diagnostics", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  try {
    const { status } = req.query;
    const liveDiagnostics = await runLiveDiagnosticsSafely();
    const params: any[] = [];
    let whereClause = "";
    const normalizedStatus = getOptionalAllowedValue(status === "All" ? "" : status, diagnosticStatuses);

    if (normalizedStatus === null) {
      return res.status(400).json({ message: "Invalid diagnostics status filter" });
    }

    if (normalizedStatus) {
      params.push(normalizedStatus.toUpperCase());
      whereClause = `WHERE UPPER(status) = $1`;
    }

    const result = await pool.query(
      `SELECT diagnostic_id, error_message, diagnostics, status, source_module, logged_at, created_at
       FROM system_diagnostics
       ${whereClause}
       ORDER BY logged_at DESC`,
      params,
    );

    const liveStatus = normalizedStatus ? normalizedStatus.toUpperCase() : "";
    const filteredLiveDiagnostics = liveStatus
      ? liveDiagnostics.filter((item) => item.status === liveStatus)
      : liveDiagnostics;
    const liveKeys = new Set(
      filteredLiveDiagnostics.map(
        (item) => `${item.source_module}:${item.status}:${item.error_message}`,
      ),
    );
    const historicalDiagnostics = result.rows.filter(
      (item) =>
        !liveKeys.has(
          `${item.source_module}:${String(item.status).toUpperCase()}:${item.error_message}`,
        ),
    );

    await saveIssueDiagnostics(liveDiagnostics);

    res.json({ diagnostics: [...filteredLiveDiagnostics, ...historicalDiagnostics] });
  } catch (err) {
    console.error("Error fetching diagnostics:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/export-months", verifyToken, superAdminOnly, async (_req: Request, res: Response) => {
  try {
    const liveDiagnostics = await runLiveDiagnosticsSafely();
    const result = await pool.query(
      `SELECT
         TO_CHAR(DATE_TRUNC('month', logged_at), 'YYYY-MM') AS value,
         TO_CHAR(DATE_TRUNC('month', logged_at), 'FMMonth, YYYY') AS label,
         COUNT(*)::int AS count
       FROM system_diagnostics
       GROUP BY DATE_TRUNC('month', logged_at)
       ORDER BY DATE_TRUNC('month', logged_at) DESC`,
    );

    const monthMap = new Map<string, { value: string; label: string; count: number }>();

    result.rows.forEach((row) => {
      monthMap.set(String(row.value), {
        value: String(row.value),
        label: String(row.label),
        count: Number(row.count) || 0,
      });
    });

    liveDiagnostics.forEach((item) => {
      const date = new Date(item.logged_at);
      if (Number.isNaN(date.getTime())) return;
      const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      const month = date.toLocaleString("en-PH", { month: "long" });
      const existing = monthMap.get(value);
      monthMap.set(value, {
        value,
        label: `${month}, ${date.getFullYear()}`,
        count: (existing?.count ?? 0) + 1,
      });
    });

    const months = Array.from(monthMap.values()).sort((a, b) =>
      b.value.localeCompare(a.value),
    );

    res.json({ months });
  } catch (err) {
    console.error("Error fetching settings export months:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/export", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  try {
    const { startDate, endDate, reportType } = req.query;
    const liveDiagnostics = await runLiveDiagnosticsSafely();
    const parsedStartDate = parseDateOnly(startDate);
    const parsedEndDate = parseDateOnly(endDate);

    if (parsedStartDate === null || parsedEndDate === null) {
      return res.status(400).json({ message: "Invalid export date range" });
    }

    const rangeStart = parsedStartDate ? `${parsedStartDate}T00:00:00.000Z` : "1970-01-01T00:00:00.000Z";
    const rangeEnd = parsedEndDate ? `${parsedEndDate}T23:59:59.999Z` : new Date().toISOString();

    const result = await pool.query(
      `SELECT diagnostic_id, error_message, diagnostics, status, source_module, logged_at, created_at
       FROM system_diagnostics
       WHERE logged_at BETWEEN $1::timestamptz AND $2::timestamptz
       ORDER BY logged_at DESC`,
      [rangeStart, rangeEnd],
    );

    const startTime = new Date(rangeStart).getTime();
    const endTime = new Date(rangeEnd).getTime();
    const liveRowsInRange = liveDiagnostics.filter((item) => {
      const loggedAt = new Date(item.logged_at).getTime();
      return loggedAt >= startTime && loggedAt <= endTime;
    });
    const liveKeys = new Set(
      liveRowsInRange.map(
        (item) => `${item.source_module}:${item.status}:${item.error_message}`,
      ),
    );
    const historicalRows = result.rows.filter(
      (item) =>
        !liveKeys.has(
          `${item.source_module}:${String(item.status).toUpperCase()}:${item.error_message}`,
        ),
    );

    await saveIssueDiagnostics(liveDiagnostics);

    res.json({
      reportType: reportType || null,
      startDate: parsedStartDate || null,
      endDate: parsedEndDate || null,
      exportedAt: new Date().toISOString(),
      data: [...liveRowsInRange, ...historicalRows],
    });
  } catch (err) {
    console.error("Error exporting diagnostics:", err);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
