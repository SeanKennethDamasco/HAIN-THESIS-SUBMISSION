import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { normalizeString, parseBoundedInt, parseDateOnly } from "../security";

const router = Router();
const EXPORT_LIMIT = 5000;
const superAdminOnly = requireRole(["super_admin"]);

const buildAuditFilters = (req: Request) => {
  const params: any[] = [];
  const conditions: string[] = [];

  const moduleFilter = normalizeString(req.query.module);
  const actionFilter = normalizeString(req.query.action);
  const searchFilter = normalizeString(req.query.search);
  const adminIdFilter = normalizeString(req.query.adminId);
  const startDateFilter = parseDateOnly(req.query.startDate);
  const endDateFilter = parseDateOnly(req.query.endDate);

  if (startDateFilter === null || endDateFilter === null) {
    return { error: "Invalid audit date filter" };
  }

  if (moduleFilter) {
    params.push(moduleFilter);
    conditions.push(`l.module = $${params.length}`);
  }

  if (actionFilter) {
    params.push(actionFilter);
    conditions.push(`l.action = $${params.length}`);
  }

  if (adminIdFilter) {
    params.push(adminIdFilter);
    conditions.push(`l.admin_id::text = $${params.length}`);
  }

  if (startDateFilter) {
    params.push(`${startDateFilter}T00:00:00.000Z`);
    conditions.push(`l.created_at >= $${params.length}::timestamptz`);
  }

  if (endDateFilter) {
    params.push(`${endDateFilter}T23:59:59.999Z`);
    conditions.push(`l.created_at <= $${params.length}::timestamptz`);
  }

  if (searchFilter) {
    params.push(`%${searchFilter}%`);
    const searchParam = `$${params.length}`;
    conditions.push(`(
      l.description ILIKE ${searchParam}
      OR l.action ILIKE ${searchParam}
      OR l.entity_type ILIKE ${searchParam}
      OR COALESCE(l.entity_id, '') ILIKE ${searchParam}
      OR l.metadata::text ILIKE ${searchParam}
      OR COALESCE(a.email, '') ILIKE ${searchParam}
      OR COALESCE(a.first_name, '') ILIKE ${searchParam}
      OR COALESCE(a.last_name, '') ILIKE ${searchParam}
    )`);
  }

  return {
    params,
    whereClause: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "",
  };
};

const baseSelect = `
  SELECT
    l.id,
    l.admin_id,
    l.module,
    l.action,
    l.entity_type,
    l.entity_id,
    l.description,
    l.metadata,
    l.method,
    l.route,
    l.ip_address,
    l.user_agent,
    l.created_at,
    json_build_object(
      'id', a.id,
      'email', a.email,
      'first_name', a.first_name,
      'last_name', a.last_name,
      'middle_name', a.middle_name,
      'role', a.role
    ) AS admin
  FROM audit_logs l
  LEFT JOIN admins a ON a.id = l.admin_id
`;

router.get("/export-months", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  try {
    const filters = buildAuditFilters(req);
    if ("error" in filters) {
      return res.status(400).json({ message: filters.error });
    }

    const result = await pool.query(
      `
        SELECT
          TO_CHAR(DATE_TRUNC('month', l.created_at), 'YYYY-MM') AS value,
          TO_CHAR(DATE_TRUNC('month', l.created_at), 'FMMonth, YYYY') AS label,
          COUNT(*)::int AS count
        FROM audit_logs l
        LEFT JOIN admins a ON a.id = l.admin_id
        ${filters.whereClause}
        GROUP BY DATE_TRUNC('month', l.created_at)
        ORDER BY DATE_TRUNC('month', l.created_at) DESC
      `,
      filters.params,
    );

    res.json({ months: result.rows });
  } catch (err) {
    console.error("Error fetching audit export months:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  try {
    const page = parseBoundedInt(req.query.page, 1, 1, 10_000);
    const limit = parseBoundedInt(req.query.limit, 10, 1, 100);
    const offset = (page - 1) * limit;
    const filters = buildAuditFilters(req);
    if ("error" in filters) {
      return res.status(400).json({ message: filters.error });
    }

    const logsQuery = `
      ${baseSelect}
      ${filters.whereClause}
      ORDER BY l.created_at DESC, l.id DESC
      LIMIT $${filters.params.length + 1}
      OFFSET $${filters.params.length + 2}
    `;

    const countQuery = `
      SELECT COUNT(*)::int AS total
      FROM audit_logs l
      LEFT JOIN admins a ON a.id = l.admin_id
      ${filters.whereClause}
    `;

    const [logsResult, countResult] = await Promise.all([
      pool.query(logsQuery, [...filters.params, limit, offset]),
      pool.query(countQuery, filters.params),
    ]);

    const total = countResult.rows[0]?.total ?? 0;

    res.json({
      logs: logsResult.rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    console.error("Error fetching audit logs:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/export", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  try {
    const filters = buildAuditFilters(req);
    if ("error" in filters) {
      return res.status(400).json({ message: filters.error });
    }

    const result = await pool.query(
      `
        ${baseSelect}
        ${filters.whereClause}
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT ${EXPORT_LIMIT}
      `,
      filters.params,
    );

    res.json({
      exportedAt: new Date().toISOString(),
      total: result.rows.length,
      limit: EXPORT_LIMIT,
      rows: result.rows,
    });
  } catch (err) {
    console.error("Error exporting audit logs:", err);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
