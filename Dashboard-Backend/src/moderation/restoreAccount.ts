import type { PoolClient } from "pg";
import { LegacyModerationError, type LegacyModerationAudit } from "./legacyModerationAction";

/** Uses the same user-row lock as sanctions. Never lifts a restriction. */
export async function restoreAccountInTransaction(
  pool: { connect: () => Promise<PoolClient> },
  userId: string,
  writeAudit: (client: PoolClient, event: LegacyModerationAudit) => Promise<void>,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const user = (await client.query(
      `SELECT user_id, status, is_active, deletion_requested_at, deleted_at
       FROM users WHERE user_id = $1 FOR UPDATE`, [userId],
    )).rows[0];
    if (!user || user.deleted_at != null) throw new LegacyModerationError(404, "User not found or already deleted.");
    if (user.status !== "pending_deletion" || user.deletion_requested_at == null) {
      throw new LegacyModerationError(409, "Only an account with a pending deletion request can be restored. Existing restrictions must be handled separately.");
    }
    const restriction = (await client.query(
      `SELECT status FROM user_moderation WHERE user_id = $1
       ORDER BY updated_at DESC NULLS LAST, id DESC LIMIT 1 FOR UPDATE`, [userId],
    )).rows[0];
    // Even an expired/NULL deadline is not permission to lift a recorded sanction here.
    if (restriction && !["unban", "unsuspend"].includes(restriction.status)) {
      throw new LegacyModerationError(409, "Account restriction data must be resolved before restoring this deletion request.");
    }
    // Evaluate database time after acquiring locks, including when a concurrent action made us wait.
    const result = await client.query(
      `UPDATE users SET status = 'active', is_active = TRUE, deletion_requested_at = NULL
       WHERE user_id = $1 AND status = 'pending_deletion' AND deleted_at IS NULL
         AND deletion_requested_at <= clock_timestamp()
         AND deletion_requested_at > clock_timestamp() - INTERVAL '30 days'
       RETURNING user_id, status, is_active, deletion_requested_at, deleted_at`, [userId],
    );
    if (result.rowCount !== 1) throw new LegacyModerationError(409, "The deletion request is outside the 30-day restoration grace period or has an invalid date.");
    const restored = result.rows[0];
    await writeAudit(client, {
      action: "restore_account",
      description: "Cancelled an eligible account deletion request and restored account access.",
      metadata: {
        userId, previousStatus: user.status, nextStatus: restored.status,
        previousIsActive: user.is_active, nextIsActive: restored.is_active,
        previousDeletionRequestedAt: user.deletion_requested_at, deletionRequestedAt: null,
      },
    });
    await client.query("COMMIT");
    return restored;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
