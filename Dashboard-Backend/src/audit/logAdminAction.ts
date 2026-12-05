import { Request } from "express";
import { Pool, PoolClient } from "pg";
import pool from "../db/neon";

type Queryable = Pool | PoolClient;

export interface AuditRequestDetails {
  method?: string | null;
  route?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface AuditLogInput extends AuditRequestDetails {
  adminId?: number | null;
  module: string;
  action: string;
  description: string;
  entityType?: string | null;
  entityId?: string | number | null;
  metadata?: Record<string, unknown> | null;
}

const cleanText = (value?: string | null) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

export const getAuditRequestDetails = (req: Request): AuditRequestDetails => ({
  method: req.method,
  route: req.originalUrl,
  ipAddress: req.ip || req.socket.remoteAddress || null,
  userAgent: req.get("user-agent") || null,
});

export const logAdminAction = async (
  input: AuditLogInput,
  client?: Queryable,
) => {
  const executor = client ?? pool;

  await executor.query(
    `INSERT INTO audit_logs (
      admin_id,
      module,
      action,
      entity_type,
      entity_id,
      description,
      metadata,
      method,
      route,
      ip_address,
      user_agent
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11)`,
    [
      input.adminId ?? null,
      input.module,
      input.action,
      cleanText(input.entityType),
      input.entityId?.toString() ?? null,
      input.description,
      JSON.stringify(input.metadata ?? {}),
      cleanText(input.method),
      cleanText(input.route),
      cleanText(input.ipAddress),
      cleanText(input.userAgent),
    ],
  );
};
