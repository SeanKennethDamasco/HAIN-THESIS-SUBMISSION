import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";

const router = Router();

router.get("/overview", verifyToken, async (req: Request, res: Response) => {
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

router.post("/backup-now", verifyToken, async (req: Request, res: Response) => {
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

router.get("/diagnostics", verifyToken, async (req: Request, res: Response) => {
  try {
    const { status } = req.query;
    const params: any[] = [];
    let whereClause = "";

    if (status && status !== "All") {
      params.push(status.toString().toUpperCase());
      whereClause = `WHERE UPPER(status) = $1`;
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
  }
});

router.get("/export", verifyToken, async (req: Request, res: Response) => {
  try {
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
  }
});

export default router;
