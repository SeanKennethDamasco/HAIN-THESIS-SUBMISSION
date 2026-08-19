import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import {
  buildSessionExpiry,
  createAdminSession,
  createSessionId,
  getSessionInvalidMessage,
  getSessionState,
  invalidateActiveSessions,
  invalidateSessionById,
  SESSION_INVALID_MESSAGE,
} from "../auth/session";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";

const router = Router();

type AdminRecord = {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  middle_name: string | null;
  role: string;
  profile_picture: string | null;
  last_login: string | Date | null;
  is_active?: boolean;
};

const buildAdminPayload = (admin: AdminRecord, sessionId: string) => ({
  id: admin.id,
  email: admin.email,
  first_name: admin.first_name,
  last_name: admin.last_name,
  middle_name: admin.middle_name,
  role: admin.role,
  profile_picture: admin.profile_picture,
  last_login: admin.last_login,
  sessionId,
});

const signAdminToken = (admin: AdminRecord, sessionId: string) =>
  jwt.sign(buildAdminPayload(admin, sessionId), process.env.JWT_SECRET!, {
    expiresIn: "8h",
  });

router.post("/login", async (req: Request, res: Response) => {
  const { email, password } = req.body;
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const normalizedEmail = typeof email === "string" ? email.trim() : "";

    const result = await client.query(
      "SELECT * FROM admins WHERE email = $1 LIMIT 1 FOR UPDATE",
      [normalizedEmail],
    );

    const admin = result.rows[0];

    if (!admin) {
      await client.query("ROLLBACK");
      res.status(401).json({ message: "Invalid email or password" });
      return;
    }

    if (admin.is_active === false) {
      await client.query("ROLLBACK");
      res.status(403).json({ message: "Admin account is deactivated" });
      return;
    }

    const isMatch = await bcrypt.compare(password, admin.password_hash);

    if (!isMatch) {
      await client.query("ROLLBACK");
      res.status(401).json({ message: "Invalid email or password" });
      return;
    }

    const sessionId = createSessionId();
    const tokenExpiresAt = buildSessionExpiry();

    await invalidateActiveSessions(client, admin.id);
    await createAdminSession(client, admin.id, sessionId, tokenExpiresAt);

    await client.query("UPDATE admins SET last_login = NOW() WHERE id = $1", [
      admin.id,
    ]);

    const updated = await client.query(
      "SELECT last_login FROM admins WHERE id = $1",
      [admin.id],
    );

    const token = signAdminToken(
      { ...admin, last_login: updated.rows[0].last_login },
      sessionId,
    );

    await logAdminAction(
      {
        adminId: admin.id,
        module: "auth",
        action: "login",
        entityType: "admin",
        entityId: admin.id,
        description: `Admin ${admin.email} signed in.`,
        metadata: {
          email: admin.email,
          sessionId,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("COMMIT");
    res.json({ token });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

router.get("/me", verifyToken, async (req: Request, res: Response) => {
  try {
    const adminId = (req as any).user?.id;

    const result = await pool.query(
      `SELECT id, email, first_name, last_name, middle_name, role, profile_picture, last_login, is_active
       FROM admins
       WHERE id = $1`,
      [adminId],
    );

    if (result.rowCount === 0) {
      res.status(404).json({ message: "Admin account not found" });
      return;
    }

    res.json({ admin: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.patch("/me", verifyToken, async (req: Request, res: Response) => {
  const adminId = (req as any).user?.id;
  const sessionId = (req as any).user?.sessionId;
  const rawProfilePicture = req.body?.profile_picture;
  const profilePicture =
    typeof rawProfilePicture === "string" && rawProfilePicture.trim()
      ? rawProfilePicture.trim()
      : null;

  if (profilePicture && profilePicture.length > 1_500_000) {
    res.status(400).json({ message: "Profile picture is too large" });
    return;
  }

  try {
    const result = await pool.query(
      `UPDATE admins
       SET profile_picture = $2
       WHERE id = $1
       RETURNING id, email, first_name, last_name, middle_name, role, profile_picture, last_login, is_active`,
      [adminId, profilePicture],
    );

    if (result.rowCount === 0) {
      res.status(404).json({ message: "Admin account not found" });
      return;
    }

    await logAdminAction({
      adminId,
      module: "auth",
      action: "update_profile",
      entityType: "admin",
      entityId: adminId,
      description: `Admin ${(req as any).user?.email ?? adminId} updated profile settings.`,
      metadata: { changedFields: ["profile_picture"] },
      ...getAuditRequestDetails(req),
    });

    const admin = result.rows[0] as AdminRecord;
    res.json({
      admin,
      token: signAdminToken(admin, sessionId),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.patch("/me/password", verifyToken, async (req: Request, res: Response) => {
  const adminId = (req as any).user?.id;
  const { currentPassword, newPassword } = req.body ?? {};

  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    res.status(400).json({ message: "Current and new passwords are required" });
    return;
  }

  if (newPassword.length < 8) {
    res.status(400).json({ message: "New password must be at least 8 characters" });
    return;
  }

  try {
    const result = await pool.query(
      "SELECT id, email, password_hash FROM admins WHERE id = $1",
      [adminId],
    );

    if (result.rowCount === 0) {
      res.status(404).json({ message: "Admin account not found" });
      return;
    }

    const admin = result.rows[0];
    const isCurrentPasswordValid = await bcrypt.compare(
      currentPassword,
      admin.password_hash,
    );

    if (!isCurrentPasswordValid) {
      res.status(401).json({ message: "Current password is incorrect" });
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await pool.query("UPDATE admins SET password_hash = $2 WHERE id = $1", [
      adminId,
      passwordHash,
    ]);

    await logAdminAction({
      adminId,
      module: "auth",
      action: "change_password",
      entityType: "admin",
      entityId: adminId,
      description: `Admin ${admin.email} changed their password.`,
      metadata: { changedFields: ["password_hash"] },
      ...getAuditRequestDetails(req),
    });

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/logout", verifyToken, async (req: Request, res: Response) => {
  try {
    const sessionId = (req as any).user?.sessionId;

    if (sessionId) {
      await invalidateSessionById(sessionId);
    }

    const adminUser = (req as any).user;
    await logAdminAction({
      adminId: adminUser?.id ?? null,
      module: "auth",
      action: "logout",
      entityType: "admin",
      entityId: adminUser?.id ?? null,
      description: `Admin ${adminUser?.email ?? "unknown"} signed out.`,
      metadata: {
        email: adminUser?.email ?? null,
        sessionId: adminUser?.sessionId ?? null,
      },
      ...getAuditRequestDetails(req),
    });

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.get("/session-status", async (req: Request, res: Response) => {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    res.status(401).json({ active: false, message: "No token provided" });
    return;
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as {
      id?: number;
      sessionId?: string;
    };

    if (!decoded.id || !decoded.sessionId) {
      res.status(401).json({
        active: false,
        message: SESSION_INVALID_MESSAGE,
      });
      return;
    }

    const sessionState = await getSessionState(decoded.id, decoded.sessionId);

    if (!sessionState.active) {
      res.status(401).json({
        active: false,
        reason: sessionState.reason,
        message: getSessionInvalidMessage(sessionState.reason),
      });
      return;
    }

    res.json({ active: true });
  } catch {
    res.status(403).json({
      active: false,
      reason: "expired",
      message: "Invalid or expired token",
    });
  }
});

export default router;
