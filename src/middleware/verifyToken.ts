import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import {
  getSessionInvalidMessage,
  getSessionState,
  SESSION_INVALID_MESSAGE,
} from "../auth/session";

export const verifyToken = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    res.status(401).json({ message: "No token provided" });
    return;
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET!) as {
      id?: number;
      sessionId?: string;
    };

    if (!decoded.id || !decoded.sessionId) {
      res.status(401).json({ message: SESSION_INVALID_MESSAGE });
      return;
    }

    const sessionState = await getSessionState(decoded.id, decoded.sessionId);

    if (!sessionState.active) {
      res.status(401).json({
        message: getSessionInvalidMessage(sessionState.reason),
      });
      return;
    }

    (req as any).user = decoded;
    next();
  } catch {
    res.status(403).json({ message: "Invalid or expired token" });
  }
};
