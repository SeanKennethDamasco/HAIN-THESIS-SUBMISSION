import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { trackDailyActiveUser, query } from "../../db.js";

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET;

// List of paths that should skip account status check (recovery, appeals, data-rights)
const ACCOUNT_STATUS_CHECK_EXEPTIONS = [
  "/auth/recover",
  "/auth/appeal",
  "/auth/data-request",
  "/auth/account", // DELETE account endpoint
];

function shouldSkipAccountStatusCheck(req) {
  const path = req.path;
  return ACCOUNT_STATUS_CHECK_EXEPTIONS.some((exception) => path.startsWith(exception));
}

export async function authMiddleware(req, res, next) {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({ error: "No token provided." });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);

    if (payload?.token_type && payload.token_type !== "access") {
      return res.status(401).json({ error: "Invalid token." });
    }

    // Check account status unless this is an exception path
    if (!shouldSkipAccountStatusCheck(req)) {
      const userResult = await query(
        `SELECT user_id, email, is_active, account_status, banned_at, suspended_at
         FROM users
         WHERE user_id = $1
         LIMIT 1`,
        [payload.user_id]
      );

      if (userResult.rowCount === 0) {
        return res.status(401).json({ error: "User not found." });
      }

      const user = userResult.rows[0];

      // Check if account is deactivated
      if (user.is_active === false) {
        return res.status(403).json({ error: "Account is deactivated." });
      }

      // Check if account is banned
      if (user.account_status === "banned") {
        return res.status(403).json({
          error: "Account is banned.",
          bannedAt: user.banned_at,
        });
      }

      // Check if account is suspended
      if (user.account_status === "suspended") {
        return res.status(403).json({
          error: "Account is suspended.",
          suspendedAt: user.suspended_at,
        });
      }

      // Merge user data into payload
      req.user = { ...payload, ...user };
    } else {
      // For exception paths, just use the payload
      req.user = payload;
    }

    trackDailyActiveUser(req.user.user_id); // fire-and-forget DAU tracking
    next();
  } catch (err) {
    if (err.name === "JsonWebTokenError") {
      return res.status(401).json({ error: "Invalid token." });
    }
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Token expired." });
    }
    console.error("Auth middleware error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}
