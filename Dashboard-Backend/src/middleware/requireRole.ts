import { Request, Response, NextFunction } from "express";

export type AdminRole = "super_admin" | "admin" | "moderator";

export const adminRoles = new Set<AdminRole>([
  "super_admin",
  "admin",
  "moderator",
]);

export const requireRole =
  (allowedRoles: string[]) =>
  (req: Request, res: Response, next: NextFunction) => {
    const role = (req as any).user?.role;

    if (typeof role !== "string" || !allowedRoles.includes(role)) {
      res.status(403).json({ message: "You are not authorized to access this resource" });
      return;
    }

    next();
  };
