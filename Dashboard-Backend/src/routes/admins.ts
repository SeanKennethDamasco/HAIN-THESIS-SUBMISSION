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

const serializePasswordRequest = (row: any) => ({
  id: row.id,
  admin_id: row.admin_id,
  status: row.status,
  created_at: row.created_at,
  resolved_at: row.resolved_at,
  resolved_by: row.resolved_by,
  admin: {
    id: row.admin_id,
    email: row.email,
    first_name: row.first_name,
    last_name: row.last_name,
    middle_name: row.middle_name,
    role: row.role,
  },
});

const adminReturningSql = `id,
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
  created_at`;

router.post(
  "/me/request-password-change",
  verifyToken,
  async (req: Request, res: Response) => {
    const adminId = (req as any).user?.id;

    if (!adminId) {
      res.status(401).json({ message: "No authenticated admin found" });
      return;
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const existing = await client.query(
        `SELECT r.id,
                r.admin_id,
                r.status,
                r.created_at,
                r.resolved_at,
                r.resolved_by,
                a.email,
                a.first_name,
                a.last_name,
                a.middle_name,
                a.role
         FROM password_change_requests r
         JOIN admins a ON a.id = r.admin_id
         WHERE r.admin_id = $1
           AND r.status = 'pending'
         LIMIT 1`,
        [adminId],
      );

      if ((existing.rowCount ?? 0) > 0) {
        await client.query("COMMIT");
        res.json({ request: serializePasswordRequest(existing.rows[0]), existing: true });
        return;
      }

      const result = await client.query(
        `INSERT INTO password_change_requests (admin_id)
         VALUES ($1)
         RETURNING id, admin_id, status, created_at, resolved_at, resolved_by`,
        [adminId],
      );

      const adminResult = await client.query(
        "SELECT email, first_name, last_name, middle_name, role FROM admins WHERE id = $1",
        [adminId],
      );

      const requestRow = {
        ...result.rows[0],
        ...adminResult.rows[0],
      };

      await logAdminAction(
        {
          adminId,
          module: "admins",
          action: "request_password_change",
          entityType: "password_change_request",
          entityId: result.rows[0].id,
          description: `Admin ${adminResult.rows[0]?.email ?? adminId} requested a password change.`,
          metadata: {
            requestId: result.rows[0].id,
            adminId,
          },
          ...getAuditRequestDetails(req),
        },
        client,
      );

      await client.query("COMMIT");
      res.status(201).json({
        request: serializePasswordRequest(requestRow),
        existing: false,
      });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("Error requesting password change:", err);
      res.status(500).json({ message: "Server error" });
    } finally {
      client.release();
    }
  },
);

router.get(
  "/requests",
  verifyToken,
  superAdminOnly,
  async (_req: Request, res: Response) => {
    try {
      const result = await pool.query(
        `SELECT r.id,
                r.admin_id,
                r.status,
                r.created_at,
                r.resolved_at,
                r.resolved_by,
                a.email,
                a.first_name,
                a.last_name,
                a.middle_name,
                a.role
         FROM password_change_requests r
         JOIN admins a ON a.id = r.admin_id
         WHERE r.status = 'pending'
         ORDER BY r.created_at ASC`,
      );

      res.json({ requests: result.rows.map(serializePasswordRequest) });
    } catch (err) {
      console.error("Error fetching password change requests:", err);
      res.status(500).json({ message: "Server error" });
    }
  },
);

router.patch(
  "/requests/:id",
  verifyToken,
  superAdminOnly,
  async (req: Request, res: Response) => {
    const rawRequestId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const requestId = Number.parseInt(rawRequestId, 10);
    const action = normalizeString(req.body?.action).toLowerCase();
    const newPassword = normalizeString(req.body?.newPassword ?? req.body?.password);
    const actorId = (req as any).user?.id ?? null;

    if (!Number.isInteger(requestId)) {
      res.status(400).json({ message: "Invalid request id" });
      return;
    }

    if (action !== "approve" && action !== "deny") {
      res.status(400).json({ message: "Action must be approve or deny" });
      return;
    }

    if (action === "approve" && newPassword.length < 8) {
      res.status(400).json({ message: "New password must be at least 8 characters" });
      return;
    }

    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      const existing = await client.query(
        `SELECT r.id,
                r.admin_id,
                r.status,
                a.email
         FROM password_change_requests r
         JOIN admins a ON a.id = r.admin_id
         WHERE r.id = $1
           AND r.status = 'pending'
         FOR UPDATE`,
        [requestId],
      );

      if (existing.rowCount === 0) {
        await client.query("ROLLBACK");
        res.status(404).json({ message: "Pending request not found" });
        return;
      }

      const requestRow = existing.rows[0];
      const nextStatus = action === "approve" ? "approved" : "denied";

      if (action === "approve") {
        const passwordHash = await bcrypt.hash(newPassword, 12);
        await client.query("UPDATE admins SET password_hash = $2 WHERE id = $1", [
          requestRow.admin_id,
          passwordHash,
        ]);
        await invalidateActiveSessions(client, requestRow.admin_id, "expired");
      }

      const resolved = await client.query(
        `UPDATE password_change_requests
         SET status = $2,
             resolved_at = NOW(),
             resolved_by = $3
         WHERE id = $1
         RETURNING id, admin_id, status, created_at, resolved_at, resolved_by`,
        [requestId, nextStatus, actorId],
      );

      await logAdminAction(
        {
          adminId: actorId,
          module: "admins",
          action: action === "approve"
            ? "approve_password_change_request"
            : "deny_password_change_request",
          entityType: "password_change_request",
          entityId: requestId,
          description: `${action === "approve" ? "Approved" : "Denied"} password change request for ${requestRow.email}.`,
          metadata: {
            requestId,
            targetAdminId: requestRow.admin_id,
            email: requestRow.email,
            status: nextStatus,
          },
          ...getAuditRequestDetails(req),
        },
        client,
      );

      await client.query("COMMIT");
      res.json({ request: resolved.rows[0] });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("Error resolving password change request:", err);
      res.status(500).json({ message: "Server error" });
    } finally {
      client.release();
    }
  },
);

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

router.patch("/:id", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  const rawTargetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const targetId = Number.parseInt(rawTargetId, 10);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const actorId = (req as any).user?.id;

  if (!Number.isInteger(targetId)) {
    res.status(400).json({ message: "Invalid admin id" });
    return;
  }

  if (targetId === actorId) {
    res.status(400).json({ message: "Use Account Settings for your own account" });
    return;
  }

  const email = normalizeEmail(body.email);
  const firstName = getNameField(body, "first_name", "firstName");
  const lastName = getNameField(body, "last_name", "lastName");
  const middleNameRaw = getNameField(body, "middle_name", "middleName");
  const password = normalizeString(body.password ?? body.newPassword);
  const changedFields: string[] = [];

  if (Object.prototype.hasOwnProperty.call(body, "email") && (!email || !email.includes("@"))) {
    res.status(400).json({ message: "Valid email is required" });
    return;
  }

  if (Object.prototype.hasOwnProperty.call(body, "password") && password.length < 8) {
    res.status(400).json({ message: "Password must be at least 8 characters" });
    return;
  }

  if (Object.prototype.hasOwnProperty.call(body, "newPassword") && password.length < 8) {
    res.status(400).json({ message: "Password must be at least 8 characters" });
    return;
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existing = await client.query(
      "SELECT id, email, first_name, last_name, middle_name FROM admins WHERE id = $1 AND is_active = TRUE FOR UPDATE",
      [targetId],
    );

    if (existing.rowCount === 0) {
      await client.query("ROLLBACK");
      res.status(404).json({ message: "Active admin account not found" });
      return;
    }

    const current = existing.rows[0];
    const nextEmail = Object.prototype.hasOwnProperty.call(body, "email")
      ? email
      : current.email;
    const nextFirstName = Object.prototype.hasOwnProperty.call(body, "first_name") ||
      Object.prototype.hasOwnProperty.call(body, "firstName")
        ? firstName
        : current.first_name;
    const nextLastName = Object.prototype.hasOwnProperty.call(body, "last_name") ||
      Object.prototype.hasOwnProperty.call(body, "lastName")
        ? lastName
        : current.last_name;
    const nextMiddleName = Object.prototype.hasOwnProperty.call(body, "middle_name") ||
      Object.prototype.hasOwnProperty.call(body, "middleName")
        ? middleNameRaw || null
        : current.middle_name;

    if (!nextFirstName || !nextLastName) {
      await client.query("ROLLBACK");
      res.status(400).json({ message: "First name and last name are required" });
      return;
    }

    if (nextEmail !== current.email) changedFields.push("email");
    if (nextFirstName !== current.first_name) changedFields.push("first_name");
    if (nextLastName !== current.last_name) changedFields.push("last_name");
    if (nextMiddleName !== current.middle_name) changedFields.push("middle_name");
    if (password) changedFields.push("password_hash");

    if (changedFields.length === 0) {
      await client.query("ROLLBACK");
      res.status(400).json({ message: "No changes provided" });
      return;
    }

    const passwordHash = password ? await bcrypt.hash(password, 12) : null;
    const result = await client.query(
      `UPDATE admins
       SET email = $2,
           first_name = $3,
           last_name = $4,
           middle_name = $5,
           password_hash = COALESCE($6, password_hash)
       WHERE id = $1
       RETURNING ${adminReturningSql}`,
      [targetId, nextEmail, nextFirstName, nextLastName, nextMiddleName, passwordHash],
    );

    if (changedFields.includes("email") || changedFields.includes("password_hash")) {
      await invalidateActiveSessions(client, targetId, "expired");
    }

    await logAdminAction(
      {
        adminId: actorId,
        module: "admins",
        action: "update_admin_account",
        entityType: "admin",
        entityId: targetId,
        description: `Updated admin account ${nextEmail}.`,
        metadata: {
          targetAdminId: targetId,
          previousEmail: current.email,
          nextEmail,
          changedFields,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("COMMIT");
    res.json({ admin: serializeAdmin(result.rows[0]) });
  } catch (err: any) {
    await client.query("ROLLBACK");
    if (err?.code === "23505") {
      res.status(409).json({ message: "An admin with this email already exists" });
      return;
    }

    console.error("Error updating admin:", err);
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

router.delete("/:id/permanent", verifyToken, superAdminOnly, async (req: Request, res: Response) => {
  const rawTargetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const targetId = Number.parseInt(rawTargetId, 10);
  const actorId = (req as any).user?.id;

  if (!Number.isInteger(targetId)) {
    res.status(400).json({ message: "Invalid admin id" });
    return;
  }

  if (targetId === actorId) {
    res.status(400).json({ message: "You cannot delete your own account" });
    return;
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const existing = await client.query(
      "SELECT id, email, role FROM admins WHERE id = $1 FOR UPDATE",
      [targetId],
    );

    if (existing.rowCount === 0) {
      await client.query("ROLLBACK");
      res.status(404).json({ message: "Admin account not found" });
      return;
    }

    await invalidateActiveSessions(client, targetId, "manual_logout");

    await logAdminAction(
      {
        adminId: actorId,
        module: "admins",
        action: "delete_admin",
        entityType: "admin",
        entityId: targetId,
        description: `Deleted admin account ${existing.rows[0].email}.`,
        metadata: {
          targetAdminId: targetId,
          email: existing.rows[0].email,
          role: existing.rows[0].role,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("DELETE FROM admins WHERE id = $1", [targetId]);
    await client.query("COMMIT");
    res.json({ success: true, id: targetId });
  } catch (err: any) {
    await client.query("ROLLBACK");
    if (err?.code === "23503") {
      res.status(409).json({
        message: "This admin account has related records and cannot be permanently deleted. Archive it instead.",
      });
      return;
    }

    console.error("Error permanently deleting admin:", err);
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
