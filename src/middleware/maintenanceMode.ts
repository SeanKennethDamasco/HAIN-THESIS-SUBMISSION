import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import pool from "../db/neon";

let cachedMaintenanceMode = false;
let cachedUntil = 0;
const CACHE_MS = 10_000;

const exemptPaths = new Set([
  "/api/login",
  "/api/logout",
  "/api/me",
  "/api/session-status",
  "/api/admins/me/request-password-change",
  "/health",
]);

const getMaintenanceMode = async () => {
  const now = Date.now();
  if (now < cachedUntil) return cachedMaintenanceMode;

  const result = await pool.query(
    "SELECT value FROM system_settings WHERE key = 'maintenance_mode'",
  );

  cachedMaintenanceMode = Boolean(result.rows[0]?.value);
  cachedUntil = now + CACHE_MS;
  return cachedMaintenanceMode;
};

const getTokenRole = (req: Request) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : null;

  if (!token) return null;

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as {
      role?: string;
    };
    return decoded.role ?? null;
  } catch {
    return null;
  }
};

export const maintenanceMode = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  if (!req.path.startsWith("/api") || exemptPaths.has(req.path)) {
    next();
    return;
  }

  try {
    const enabled = await getMaintenanceMode();
    if (!enabled) {
      next();
      return;
    }

    if (getTokenRole(req) === "super_admin") {
      next();
      return;
    }

    res.status(503).json({
      message: "Maintenance mode is enabled. Please try again later.",
    });
  } catch {
    next();
  }
};
