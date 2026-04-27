import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";

const router = Router();

<<<<<<< HEAD
type DiagnosticLevel = "CRITICAL" | "WARNING" | "INFO";

interface DiagnosticRow {
  id: string;
  error_message: string;
  diagnostics: string;
  status: DiagnosticLevel;
  logged_at: string;
  source: string;
}

const DEFAULT_REPORT_TYPES = [
  {
    key: "system_performance_audit",
    label: "System Performance Audit",
    description: "Live API, database, and workload health snapshot.",
    exportColumns: ["Metric", "Value", "Status", "Timestamp"],
    sortOrder: 1,
  },
  {
    key: "error_log_summary",
    label: "Error Log Summary",
    description: "Recent diagnostics and unresolved platform issues.",
    exportColumns: ["Error Message", "Diagnostics", "Status", "Timestamp"],
    sortOrder: 2,
  },
  {
    key: "backup_history_report",
    label: "Backup History Report",
    description: "Database backup activity and integrity checks.",
    exportColumns: ["Started At", "Completed At", "Status", "Notes"],
    sortOrder: 3,
  },
] as const;

const STATUS_OPTIONS = [
  { value: "All", label: "All" },
  { value: "Critical", label: "Critical" },
  { value: "Warning", label: "Warning" },
  { value: "Info", label: "Info" },
] as const;

const normalizeDate = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

const startOfCurrentMonth = () => {
  const now = new Date();
  return isoDate(new Date(now.getFullYear(), now.getMonth(), 1));
};

const endOfCurrentMonth = () => {
  const now = new Date();
  return isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));
};

const ensureSettingsTables = async () => {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS settings_report_types (
      key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      description TEXT,
      export_columns JSONB NOT NULL DEFAULT '[]'::jsonb,
      sort_order INT NOT NULL DEFAULT 0,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS settings_backups (
      id BIGSERIAL PRIMARY KEY,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ,
      status TEXT NOT NULL DEFAULT 'completed',
      notes TEXT,
      triggered_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  for (const reportType of DEFAULT_REPORT_TYPES) {
    await pool.query(
      `
        INSERT INTO settings_report_types (
          key,
          label,
          description,
          export_columns,
          sort_order,
          is_active
        )
        VALUES ($1, $2, $3, $4::jsonb, $5, TRUE)
        ON CONFLICT (key)
        DO UPDATE SET
          label = EXCLUDED.label,
          description = EXCLUDED.description,
          export_columns = EXCLUDED.export_columns,
          sort_order = EXCLUDED.sort_order,
          updated_at = NOW()
      `,
      [
        reportType.key,
        reportType.label,
        reportType.description,
        JSON.stringify(reportType.exportColumns),
        reportType.sortOrder,
      ],
    );
  }
};

const loadReportTypes = async () => {
  await ensureSettingsTables();

  const result = await pool.query(
    `
      SELECT
        key,
        label,
        description,
        export_columns,
        sort_order
      FROM settings_report_types
      WHERE is_active = TRUE
      ORDER BY sort_order ASC, label ASC
    `,
  );

  return result.rows.map((row) => ({
    key: row.key as string,
    label: row.label as string,
    description: (row.description as string | null) ?? "",
    exportColumns: Array.isArray(row.export_columns)
      ? row.export_columns
      : [],
  }));
};

const getLatestBackup = async () => {
  await ensureSettingsTables();

  const result = await pool.query(
    `
      SELECT id, started_at, completed_at, status, notes, triggered_by
      FROM settings_backups
      ORDER BY started_at DESC
      LIMIT 1
    `,
  );

  return result.rows[0] ?? null;
};

const buildDiagnostics = async (): Promise<DiagnosticRow[]> => {
  const rows: DiagnosticRow[] = [];

  try {
    const dbStart = Date.now();
    await pool.query("SELECT 1");
    const dbResponseTime = Date.now() - dbStart;
    const dbStatus: DiagnosticLevel =
      dbResponseTime >= 1000 ? "WARNING" : "INFO";

    rows.push({
      id: "database-latency",
      error_message:
        dbStatus === "WARNING"
          ? "Database response time is elevated"
          : "Database connectivity is healthy",
      diagnostics: `Connection probe completed in ${dbResponseTime} ms.`,
      status: dbStatus,
      logged_at: new Date().toISOString(),
      source: "system",
    });
  } catch (error) {
    rows.push({
      id: "database-offline",
      error_message: "Database connectivity check failed",
      diagnostics:
        error instanceof Error ? error.message : "Unable to reach database.",
      status: "CRITICAL",
      logged_at: new Date().toISOString(),
      source: "system",
    });
  }

  try {
    const unresolvedReports = await pool.query(
      `
        SELECT
          COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE priority = 'high')::int AS high_priority
        FROM reports
        WHERE status = 'open'
      `,
    );

    const totalOpen = Number(unresolvedReports.rows[0]?.total ?? 0);
    const highPriority = Number(unresolvedReports.rows[0]?.high_priority ?? 0);

    if (totalOpen > 0) {
      rows.push({
        id: "open-reports",
        error_message:
          highPriority > 0
            ? "High-priority moderation reports require review"
            : "Open moderation reports are pending review",
        diagnostics: `${totalOpen} open reports found, ${highPriority} marked high priority.`,
        status: highPriority > 0 ? "WARNING" : "INFO",
        logged_at: new Date().toISOString(),
        source: "reports",
      });
    }
  } catch (error) {
    rows.push({
      id: "reports-query-failed",
      error_message: "Unable to load moderation report diagnostics",
      diagnostics:
        error instanceof Error ? error.message : "Report diagnostics query failed.",
      status: "WARNING",
      logged_at: new Date().toISOString(),
      source: "reports",
    });
  }

  const latestBackup = await getLatestBackup();

  if (!latestBackup) {
    rows.push({
      id: "backup-missing",
      error_message: "No database backup history found",
      diagnostics: "No rows exist yet in settings_backups.",
      status: "WARNING",
      logged_at: new Date().toISOString(),
      source: "backup",
    });
  } else {
    const startedAt = new Date(latestBackup.started_at as string);
    const backupAgeHours = (Date.now() - startedAt.getTime()) / (1000 * 60 * 60);
    rows.push({
      id: `backup-${latestBackup.id}`,
      error_message:
        backupAgeHours > 24
          ? "Latest backup is older than 24 hours"
          : "Latest backup completed successfully",
      diagnostics: `Latest backup status is ${latestBackup.status}.`,
      status: backupAgeHours > 24 ? "WARNING" : "INFO",
      logged_at: startedAt.toISOString(),
      source: "backup",
    });
  }

  return rows.sort(
    (a, b) =>
      new Date(b.logged_at).getTime() - new Date(a.logged_at).getTime(),
  );
};

const filterDiagnostics = (rows: DiagnosticRow[], statusFilter: string) => {
  const normalized = statusFilter.trim().toUpperCase();
  if (!normalized || normalized === "ALL") return rows;
  return rows.filter((row) => row.status === normalized);
};

const getPerformanceAuditRows = async () => {
  const now = new Date().toISOString();
  let dbResponseTime: number | null = null;
  let databaseStatus = "offline";

  try {
    const started = Date.now();
    await pool.query("SELECT 1");
    dbResponseTime = Date.now() - started;
    databaseStatus = "online";
  } catch {
    dbResponseTime = null;
  }

  const reportsResult = await pool.query(
    `
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE status = 'open')::int AS open
      FROM reports
    `,
  );

  const usersResult = await pool.query(
    `
      SELECT COUNT(*)::int AS total
      FROM users
      WHERE deleted_at IS NULL
    `,
  );

  return [
    {
      metric: "API Status",
      value: "online",
      status: "INFO",
      timestamp: now,
    },
    {
      metric: "Database Status",
      value: databaseStatus,
      status: databaseStatus === "online" ? "INFO" : "CRITICAL",
      timestamp: now,
    },
    {
      metric: "Database Response Time",
      value: dbResponseTime === null ? "Unavailable" : `${dbResponseTime} ms`,
      status:
        dbResponseTime === null
          ? "CRITICAL"
          : dbResponseTime >= 1000
            ? "WARNING"
            : "INFO",
      timestamp: now,
    },
    {
      metric: "Open Reports",
      value: String(Number(reportsResult.rows[0]?.open ?? 0)),
      status: Number(reportsResult.rows[0]?.open ?? 0) > 0 ? "WARNING" : "INFO",
      timestamp: now,
    },
    {
      metric: "Active Users",
      value: String(Number(usersResult.rows[0]?.total ?? 0)),
      status: "INFO",
      timestamp: now,
    },
  ];
};

const getBackupHistoryRows = async (startDate: string, endDate: string) => {
  await ensureSettingsTables();

  const result = await pool.query(
    `
      SELECT
        id,
        started_at,
        completed_at,
        status,
        notes,
        triggered_by
      FROM settings_backups
      WHERE started_at::date BETWEEN $1::date AND $2::date
      ORDER BY started_at DESC
    `,
    [startDate, endDate],
  );

  return result.rows.map((row) => ({
    started_at: row.started_at,
    completed_at: row.completed_at,
    status: row.status,
    notes: row.notes ?? (row.triggered_by ? `Triggered by ${row.triggered_by}` : ""),
  }));
};

router.get("/overview", verifyToken, async (_req: Request, res: Response) => {
  try {
    const [reportTypes, latestBackup] = await Promise.all([
      loadReportTypes(),
      getLatestBackup(),
    ]);

    res.json({
      reportTypes,
      filters: {
        statuses: STATUS_OPTIONS,
        defaultStatus: "All",
        defaultStartDate: startOfCurrentMonth(),
        defaultEndDate: endOfCurrentMonth(),
        pageSize: 5,
      },
      backup: latestBackup,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to load settings overview" });
  }
});

router.get("/backup-status", verifyToken, async (_req: Request, res: Response) => {
  try {
    const backup = await getLatestBackup();
    res.json({ backup });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to load backup status" });
=======
router.get("/backup-status", verifyToken, async (req: Request, res: Response) => {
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
>>>>>>> origin/main
  }
});

router.post("/backup-now", verifyToken, async (req: Request, res: Response) => {
  try {
<<<<<<< HEAD
    await ensureSettingsTables();

    const authUser = (req as any).user || {};
    const triggeredBy =
      authUser.email ||
      authUser.user_id ||
      authUser.userId ||
      authUser.sub ||
      authUser.id ||
      "system";

    const result = await pool.query(
      `
        INSERT INTO settings_backups (
          started_at,
          completed_at,
          status,
          notes,
          triggered_by
        )
        VALUES (NOW(), NOW(), 'completed', 'Manual backup trigger recorded by admin.', $1)
        RETURNING id, started_at, completed_at, status, notes, triggered_by
      `,
      [String(triggeredBy)],
    );

    res.json({ backup: result.rows[0] });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to trigger backup" });
=======
    const result = await pool.query(
      `INSERT INTO system_backups (backup_type, status, integrity_status, started_at, completed_at, created_at)
       VALUES ('manual', 'success', 'passed', NOW(), NOW(), NOW())
       RETURNING *`,
    );
    res.status(201).json({ backup: result.rows[0] });
  } catch (err) {
    console.error("Error creating backup:", err);
    res.status(500).json({ message: "Server error" });
>>>>>>> origin/main
  }
});

router.get("/diagnostics", verifyToken, async (req: Request, res: Response) => {
  try {
<<<<<<< HEAD
    const requestedStatus =
      typeof req.query.status === "string" ? req.query.status : "All";
    const rows = await buildDiagnostics();
    const filteredRows = filterDiagnostics(rows, requestedStatus);
    res.json({
      diagnostics: filteredRows,
      total: filteredRows.length,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to load diagnostics" });
=======
    const { status } = req.query;
    const params: any[] = [];
    let whereClause = "";

    if (status) {
      params.push(status.toString().toLowerCase());
      whereClause = `WHERE status = $1`;
    }

    const result = await pool.query(
      `SELECT diagnostic_id, error_message, diagnostics, status, source_module, logged_at, created_at
       FROM system_diagnostics
       ${whereClause}
       ORDER BY logged_at DESC`,
      params,
    );

    res.json({ diagnostics: result.rows });
  } catch (err) {
    console.error("Error fetching diagnostics:", err);
    res.status(500).json({ message: "Server error" });
>>>>>>> origin/main
  }
});

router.get("/export", verifyToken, async (req: Request, res: Response) => {
  try {
<<<<<<< HEAD
    const startDate = normalizeDate(req.query.startDate) || startOfCurrentMonth();
    const endDate = normalizeDate(req.query.endDate) || endOfCurrentMonth();
    const reportType = normalizeDate(req.query.reportType) || DEFAULT_REPORT_TYPES[0].label;

    if (reportType === "Error Log Summary") {
      const rows = await buildDiagnostics();
      return res.json({
        reportType,
        data: rows.map((row) => ({
          error_message: row.error_message,
          diagnostics: row.diagnostics,
          status: row.status,
          logged_at: row.logged_at,
        })),
      });
    }

    if (reportType === "Backup History Report") {
      const rows = await getBackupHistoryRows(startDate, endDate);
      return res.json({
        reportType,
        data: rows,
      });
    }

    const rows = await getPerformanceAuditRows();
    return res.json({
      reportType,
      data: rows,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Failed to export settings data" });
=======
    const { startDate, endDate, reportType } = req.query;

    const result = await pool.query(
      `SELECT diagnostic_id, error_message, diagnostics, status, source_module, logged_at, created_at
       FROM system_diagnostics
       WHERE logged_at BETWEEN $1 AND $2
       ORDER BY logged_at DESC`,
      [startDate, endDate],
    );

    res.json({
      reportType: reportType || null,
      startDate: startDate || null,
      endDate: endDate || null,
      exportedAt: new Date().toISOString(),
      data: result.rows,
    });
  } catch (err) {
    console.error("Error exporting diagnostics:", err);
    res.status(500).json({ message: "Server error" });
>>>>>>> origin/main
  }
});

export default router;
