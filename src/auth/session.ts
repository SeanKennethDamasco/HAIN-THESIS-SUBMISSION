import { randomUUID } from "crypto";
import type { PoolClient } from "pg";
import pool from "../db/neon";

export const SESSION_DURATION_HOURS = 8;
export const SESSION_INVALID_MESSAGE =
  "Session is no longer active. Please sign in again.";
export const SESSION_REPLACED_MESSAGE =
  "This admin account signed in from another browser or device.";
export const SESSION_EXPIRED_MESSAGE = "Your session expired. Please sign in again.";
export const SESSION_LOGGED_OUT_MESSAGE = "You have been signed out.";

const SESSION_DURATION_MS = SESSION_DURATION_HOURS * 60 * 60 * 1000;

export type SessionInvalidationReason =
  | "replaced_by_new_login"
  | "manual_logout"
  | "expired";

type SessionState =
  | { active: true }
  | {
      active: false;
      reason: SessionInvalidationReason | "missing";
    };

export const createSessionId = () => randomUUID();

export const buildSessionExpiry = () =>
  new Date(Date.now() + SESSION_DURATION_MS);

export const invalidateActiveSessions = async (
  client: PoolClient,
  adminId: number,
  reason: SessionInvalidationReason = "replaced_by_new_login",
) => {
  await client.query(
    `UPDATE admin_sessions
     SET is_active = FALSE,
         invalidated_at = NOW(),
         invalidation_reason = $2,
         updated_at = NOW()
     WHERE admin_id = $1
       AND is_active = TRUE`,
    [adminId, reason],
  );
};

export const createAdminSession = async (
  client: PoolClient,
  adminId: number,
  sessionId: string,
  tokenExpiresAt: Date,
) => {
  await client.query(
    `INSERT INTO admin_sessions (admin_id, session_id, token_expires_at)
     VALUES ($1, $2, $3)`,
    [adminId, sessionId, tokenExpiresAt],
  );
};

export const invalidateSessionById = async (
  sessionId: string,
  reason: SessionInvalidationReason = "manual_logout",
  client?: PoolClient,
) => {
  const executor = client ?? pool;

  await executor.query(
    `UPDATE admin_sessions
     SET is_active = FALSE,
         invalidated_at = NOW(),
         invalidation_reason = $2,
         updated_at = NOW()
     WHERE session_id = $1
       AND is_active = TRUE`,
    [sessionId, reason],
  );
};

export const getSessionState = async (
  adminId: number,
  sessionId: string,
): Promise<SessionState> => {
  const result = await pool.query(
    `SELECT is_active, invalidation_reason, token_expires_at
     FROM admin_sessions
     WHERE admin_id = $1
       AND session_id = $2
     LIMIT 1`,
    [adminId, sessionId],
  );

  const session = result.rows[0];

  if (!session) {
    return { active: false, reason: "missing" };
  }

  if (!session.is_active) {
    return {
      active: false,
      reason: session.invalidation_reason ?? "missing",
    };
  }

  if (new Date(session.token_expires_at) <= new Date()) {
    await invalidateSessionById(sessionId, "expired");
    return { active: false, reason: "expired" };
  }

  return { active: true };
};

export const isSessionActive = async (adminId: number, sessionId: string) => {
  const state = await getSessionState(adminId, sessionId);
  return state.active;
};

export const getSessionInvalidMessage = (
  reason: SessionInvalidationReason | "missing",
) => {
  switch (reason) {
    case "replaced_by_new_login":
      return SESSION_REPLACED_MESSAGE;
    case "manual_logout":
      return SESSION_LOGGED_OUT_MESSAGE;
    case "expired":
      return SESSION_EXPIRED_MESSAGE;
    default:
      return SESSION_INVALID_MESSAGE;
  }
};
