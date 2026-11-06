import type { PoolClient } from "pg";

export type LegacyModerationAction = "ban" | "suspend" | "unban" | "unsuspend";

export class LegacyModerationError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "LegacyModerationError";
  }
}

export interface LegacyModerationInput {
  userId: string;
  adminId: number;
  action: LegacyModerationAction;
  reason: string;
  durationDays: number | null;
}

export interface LegacyModerationAudit {
  action: string;
  description: string;
  metadata: Record<string, unknown>;
}

export async function applyLegacyModerationAction(
  client: PoolClient,
  input: LegacyModerationInput,
  writeAudit: (event: LegacyModerationAudit) => Promise<void>,
) {
  const reason = input.reason.trim();
  if (reason.length < 10 || reason.length > 2000) {
    throw new LegacyModerationError(400, "A reason between 10 and 2000 characters is required.");
  }
  if (input.action === "suspend" && (!Number.isInteger(input.durationDays) || input.durationDays! < 1 || input.durationDays! > 90)) {
    throw new LegacyModerationError(400, "Suspension duration must be a whole number from 1 to 90 days.");
  }

  const userResult = await client.query(
    `SELECT user_id::text AS user_id, email, username, display_name, status,
            deletion_requested_at, deleted_at
     FROM users WHERE user_id = $1 FOR UPDATE`,
    [input.userId],
  );
  const target = userResult.rows[0];
  if (!target || target.deleted_at != null) {
    throw new LegacyModerationError(404, "User not found");
  }

  const moderationResult = await client.query(
    `SELECT id, status, suspended_until, ban_type,
            (suspended_until IS NOT NULL AND suspended_until <= NOW()) AS suspension_expired
     FROM user_moderation
     WHERE user_id = $1
     ORDER BY updated_at DESC NULLS LAST, id DESC
     LIMIT 1 FOR UPDATE`,
    [input.userId],
  );
  const moderation = moderationResult.rows[0] ?? null;
  const currentStatus = String(target.status ?? "");
  const suspensionExpired = moderation?.suspension_expired === true;
  const activeBan = currentStatus === "banned";
  const activeSuspension = currentStatus === "suspended" && !suspensionExpired;

  // The users row is authoritative for app access. If the legacy mirror contradicts it,
  // fail closed rather than guessing which restriction an administrator intended.
  if (
    currentStatus !== "banned" && currentStatus !== "suspended" &&
    (moderation?.status === "ban" || moderation?.status === "suspend")
  ) {
    throw new LegacyModerationError(409, "Account restriction data is inconsistent; reconcile it before changing this account.");
  }

  if (input.action === "ban" || input.action === "suspend") {
    if (activeBan || activeSuspension) {
      throw new LegacyModerationError(409, "The account already has an active restriction. Lift it before applying another restriction.");
    }
  } else if (input.action === "unban" && !activeBan) {
    throw new LegacyModerationError(409, "The account does not have an active ban to lift.");
  } else if (input.action === "unsuspend" && currentStatus !== "suspended") {
    throw new LegacyModerationError(409, "The account does not have a suspension to lift.");
  }

  const finalStatus = input.action === "ban"
    ? "banned"
    : input.action === "suspend"
      ? "suspended"
      : target.deletion_requested_at != null
        ? "pending_deletion"
        : "active";
  const moderationStatus = input.action === "ban"
    ? "ban"
    : input.action === "suspend"
      ? "suspend"
      : input.action;
  const banType = input.action === "ban" ? "permanent" : input.action === "suspend" ? "temporary" : null;

  if (moderation?.id != null) {
    await client.query(
      `UPDATE user_moderation
       SET status = $1, reason = $2, suspended_until = CASE
             WHEN $1::varchar = 'suspend' THEN NOW() + make_interval(days => $3::int)
             ELSE NULL
           END,
           ban_type = $4, actioned_by = $5, updated_at = NOW()
       WHERE id = $6`,
      [moderationStatus, reason, input.durationDays, banType, input.adminId, moderation.id],
    );
  } else {
    await client.query(
      `INSERT INTO user_moderation
         (user_id, status, reason, suspended_until, ban_type, actioned_by, updated_at)
       VALUES ($1, $2, $3, CASE
         WHEN $2::varchar = 'suspend' THEN NOW() + make_interval(days => $4::int)
         ELSE NULL
       END, $5, $6, NOW())`,
      [input.userId, moderationStatus, reason, input.durationDays, banType, input.adminId],
    );
  }

  const updatedResult = await client.query(
    `UPDATE users SET status = $1, is_active = $2
     WHERE user_id = $3
     RETURNING user_id, status, is_active`,
    [finalStatus, finalStatus === "active", input.userId],
  );
  const updatedUser = updatedResult.rows[0];
  if (!updatedUser) throw new LegacyModerationError(404, "User not found");

  let revokedRefreshTokens = 0;
  if (input.action === "ban" || input.action === "suspend") {
    const revoked = await client.query(
      `UPDATE refresh_tokens SET revoked_at = NOW()
       WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
      [input.userId],
    );
    revokedRefreshTokens = revoked.rowCount ?? 0;
  }

  const displayName = target.display_name || target.username || target.email || input.userId;
  await writeAudit({
    action: `user_${input.action}`,
    description: `Updated user ${displayName} to ${finalStatus}.`,
    metadata: {
      userId: input.userId,
      previousStatus: currentStatus,
      nextStatus: finalStatus,
      reason,
      suspendedUntil: input.durationDays != null ? "database-calculated" : null,
      banType,
      revokedRefreshTokens,
    },
  });

  return { user: updatedUser, revokedRefreshTokens };
}

export async function moderateLegacyUserInTransaction(
  pool: { connect: () => Promise<PoolClient> },
  input: LegacyModerationInput,
  writeAudit: (client: PoolClient, event: LegacyModerationAudit) => Promise<void>,
) {
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("BEGIN");
    transactionStarted = true;
    const result = await applyLegacyModerationAction(client, input, (event) => writeAudit(client, event));
    await client.query("COMMIT");
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Preserve the original action/audit error; the connection is released below.
      }
    }
    throw error;
  } finally {
    client.release();
  }
}
