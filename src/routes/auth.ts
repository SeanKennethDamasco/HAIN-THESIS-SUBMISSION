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

    const token = jwt.sign(
      {
        id: admin.id,
        email: admin.email,
        first_name: admin.first_name,
        last_name: admin.last_name,
        middle_name: admin.middle_name,
        role: admin.role,
        profile_picture: admin.profile_picture,
        last_login: updated.rows[0].last_login,
        sessionId,
      },
      process.env.JWT_SECRET!,
      { expiresIn: "8h" },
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
