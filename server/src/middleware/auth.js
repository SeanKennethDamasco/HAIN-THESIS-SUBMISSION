import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { trackDailyActiveUser } from "../../db.js";

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET;

export function authMiddleware(req, res, next) {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({ error: "No token provided." });
  }

  jwt.verify(token, JWT_SECRET, (err, payload) => {
    if (err) {
      return res.status(401).json({ error: "Invalid token." });
    }

    if (payload?.token_type && payload.token_type !== "access") {
      return res.status(401).json({ error: "Invalid token." });
    }

    req.user = payload; // { user_id, email }
    trackDailyActiveUser(payload.user_id); // fire-and-forget DAU tracking
    next();
  });
}
