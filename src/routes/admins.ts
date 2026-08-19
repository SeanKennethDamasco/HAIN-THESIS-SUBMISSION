import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { adminRoles, requireRole, type AdminRole } from "../middleware/requireRole";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";
import { invalidateActiveSessions } from "../auth/session";
import { getAllowedValue, normalizeString } from "../security";

const router = Router();
const superAdminOnly = requireRole(["super_admin"]);

const normalizeEmail = (value: unknown) => normalizeString(value).toLowerCase();

const getNameField = (body: Record<string, unknown>, snake: string, camel: string) =>
  normalizeString(body[snake]) || normalizeString(body[camel]);

const serializeAdmin = (row: any) => ({
  id: row.id,
  email: row.email,
  first_name: row.first_name,
  last_name: row.last_name,
  middle_name: row.middle_name,
  role: row.role,
  profile_picture: row.profile_picture,
  last_login: row.last_login,
  is_active: row.is_active,
  deactivated_at: row.deactivated_at,
  deactivated_by: row.deactivated_by,
  created_at: row.created_at,
});

router.get("/", verifyToken, superAdminOnly, async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT id,
              email,
              first_name,
              last_name,
              middle_name,
              role,
              profile_picture,
              last_login,
              is_active,
              deactivated_at,
              deactivated_by,
              created_at
       FROM admins
       ORDER BY is_active DESC, last_name ASC NULLS LAST, first_name ASC NULLS LAST, email ASC`,
    );

    res.json({ admins: result.rows.map(serializeAdmin) });
  } catch (err) {
    console.error("Error fetching admins:", err);
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const email = normalizeEmail(body.email);
  const firstName = getNameField(body, "first_name", "firstName");
  const lastName = getNameField(body, "last_name", "lastName");
  const middleName = getNameField(body, "middle_name", "middleName") || null;
  const password = normalizeString(body.initialPassword) || normalizeString(body.password);
  const role = getAllowedValue(body.role, adminRoles);
  const actorId = (req as any).user?.id ?? null;

  if (!email || !email.includes("@")) {
    res.status(400).json({ message: "Valid email is required" });
    return;
  }

  if (!firstName || !lastName) {
    res.status(400).json({ message: "First name and last name are required" });
    return;
  }

  if (!password || password.length < 8) {
    res.status(400).json({ message: "Initial password must be at least 8 characters" });
    return;
  }

  if (!role) {
    res.status(400).json({ message: "Role must be super_admin, admin, or moderator" });
    return;
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const passwordHash = await bcrypt.hash(password, 12);
    const result = await client.query(
      `INSERT INTO admins (
         email,
         password_hash,
         first_name,
         last_name,
         middle_name,
         role,
         is_active
       )
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       RETURNING id,
                 email,
                 first_name,
                 last_name,
                 middle_name,
                 role,
                 profile_picture,
                 last_login,
                 is_active,
                 deactivated_at,
                 deactivated_by,
                 created_at`,
      [email, passwordHash, firstName, lastName, middleName, role],
    );

    const createdAdmin = result.rows[0];

    await logAdminAction(
      {
        adminId: actorId,
        module: "admins",
        action: "create_admin",
        entityType: "admin",
        entityId: createdAdmin.id,
        description: `Created admin account ${createdAdmin.email}.`,
        metadata: {
          createdAdminId: createdAdmin.id,
          email: createdAdmin.email,
          role: createdAdmin.role,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("COMMIT");
    res.status(201).json({ admin: serializeAdmin(createdAdmin) });
  } catch (err: any) {
    await client.query("ROLLBACK");
    if (err?.code === "23505") {
      res.status(409).json({ message: "An admin with this email already exists" });
      return;
    }

    console.error("Error creating admin:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

router.patch("/:id/role", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  const rawTargetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const targetId = Number.parseInt(rawTargetId, 10);
  const actorId = (req as any).user?.id;
  const role = getAllowedValue(req.body?.role, adminRoles) as AdminRole | null;

  if (!Number.isInteger(targetId)) {
    res.status(400).json({ message: "Invalid admin id" });
    return;
  }

  if (targetId === actorId) {
    res.status(400).json({ message: "You cannot change your own role" });
    return;
  }

  if (!role) {
    res.status(400).json({ message: "Role must be super_admin, admin, or moderator" });
    return;
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existing = await client.query(
      "SELECT id, email, role FROM admins WHERE id = $1 AND is_active = TRUE FOR UPDATE",
      [targetId],
    );

    if (existing.rowCount === 0) {
      await client.query("ROLLBACK");
      res.status(404).json({ message: "Active admin account not found" });
      return;
    }

    const previousRole = existing.rows[0].role;
    const result = await client.query(
      `UPDATE admins
       SET role = $2
       WHERE id = $1
       RETURNING id,
                 email,
                 first_name,
                 last_name,
                 middle_name,
                 role,
                 profile_picture,
                 last_login,
                 is_active,
                 deactivated_at,
                 deactivated_by,
                 created_at`,
      [targetId, role],
    );

    await invalidateActiveSessions(client, targetId, "expired");

    await logAdminAction(
      {
        adminId: actorId,
        module: "admins",
        action: "change_admin_role",
        entityType: "admin",
        entityId: targetId,
        description: `Changed admin ${existing.rows[0].email} role from ${previousRole} to ${role}.`,
        metadata: {
          targetAdminId: targetId,
          email: existing.rows[0].email,
          previousRole,
          nextRole: role,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("COMMIT");
    res.json({ admin: serializeAdmin(result.rows[0]) });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error changing admin role:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

router.delete("/:id", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  const rawTargetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const targetId = Number.parseInt(rawTargetId, 10);
  const actorId = (req as any).user?.id;

  if (!Number.isInteger(targetId)) {
    res.status(400).json({ message: "Invalid admin id" });
    return;
  }

  if (targetId === actorId) {
    res.status(400).json({ message: "You cannot deactivate your own account" });
    return;
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existing = await client.query(
      "SELECT id, email, role FROM admins WHERE id = $1 AND is_active = TRUE FOR UPDATE",
      [targetId],
    );

    if (existing.rowCount === 0) {
      await client.query("ROLLBACK");
      res.status(404).json({ message: "Active admin account not found" });
      return;
    }

    const result = await client.query(
      `UPDATE admins
       SET is_active = FALSE,
           deactivated_at = NOW(),
           deactivated_by = $2
       WHERE id = $1
       RETURNING id,
                 email,
                 first_name,
                 last_name,
                 middle_name,
                 role,
                 profile_picture,
                 last_login,
                 is_active,
                 deactivated_at,
                 deactivated_by,
                 created_at`,
      [targetId, actorId],
    );

    await invalidateActiveSessions(client, targetId, "manual_logout");

    await logAdminAction(
      {
        adminId: actorId,
        module: "admins",
        action: "deactivate_admin",
        entityType: "admin",
        entityId: targetId,
        description: `Deactivated admin account ${existing.rows[0].email}.`,
        metadata: {
          targetAdminId: targetId,
          email: existing.rows[0].email,
          role: existing.rows[0].role,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("COMMIT");
    res.json({ admin: serializeAdmin(result.rows[0]) });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error deactivating admin:", err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

export default router;
