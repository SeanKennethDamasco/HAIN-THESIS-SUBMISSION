import assert from "node:assert/strict";
import type { PoolClient } from "pg";
import {
  LegacyModerationError,
  moderateLegacyUserInTransaction,
  type LegacyModerationAction,
} from "./legacyModerationAction";

type UserStatus = "active" | "pending_deletion" | "banned" | "suspended";

function fixture(status: UserStatus = "active", moderationStatus: string | null = null, expired = false, deletionRequested = status === "pending_deletion") {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const user = {
    user_id: "synthetic-user",
    email: "synthetic@example.invalid",
    username: "synthetic",
    display_name: "Synthetic User",
    status,
    deletion_requested_at: deletionRequested ? new Date() : null,
    deleted_at: null,
  };
  const moderation = moderationStatus ? {
    id: 41,
    status: moderationStatus,
    suspended_until: expired ? new Date("2000-01-01T00:00:00Z") : null,
    ban_type: null,
    suspension_expired: expired,
  } : null;
  let currentStatus = status;
  let updatedStatus: string | null = null;
  let tokenRevocations = 2;
  const client = {
    query: async (sql: string, values: unknown[] = []) => {
      calls.push({ sql, values });
      if (sql.includes("FROM users WHERE user_id")) return { rows: [{ ...user, status: currentStatus }], rowCount: 1 };
      if (sql.includes("FROM user_moderation")) return { rows: moderation ? [moderation] : [], rowCount: moderation ? 1 : 0 };
      if (sql.includes("UPDATE users SET status")) {
        updatedStatus = String(values[0]);
        currentStatus = updatedStatus as UserStatus;
        return { rows: [{ user_id: user.user_id, status: updatedStatus, is_active: values[1] }], rowCount: 1 };
      }
      if (sql.includes("UPDATE refresh_tokens")) return { rows: [], rowCount: tokenRevocations };
      if (sql.includes("UPDATE user_moderation") || sql.includes("INSERT INTO user_moderation")) return { rows: [], rowCount: 1 };
      if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return { rows: [], rowCount: null };
      throw new Error(`Unexpected query in test fixture: ${sql}`);
    },
    release: () => { calls.push({ sql: "RELEASE", values: [] }); },
  } as unknown as PoolClient;
  return { client, calls, get status() { return currentStatus; }, get updatedStatus() { return updatedStatus; }, set tokenRevocations(value: number) { tokenRevocations = value; } };
}

async function act(action: LegacyModerationAction, setup?: ReturnType<typeof fixture>, extras: { durationDays?: number | null; reason?: string } = {}) {
  const db = setup ?? fixture();
  const audit: unknown[] = [];
  const result = await moderateLegacyUserInTransaction({ connect: async () => db.client }, {
    userId: "synthetic-user",
    adminId: 7,
    action,
    reason: extras.reason ?? "Synthetic moderation test reason",
    durationDays: extras.durationDays ?? null,
  }, async (_client, event) => { audit.push(event); });
  return { db, result, audit };
}

async function expectConflict(action: LegacyModerationAction, db: ReturnType<typeof fixture>, extras: { durationDays?: number | null; reason?: string } = {}) {
  await assert.rejects(
    act(action, db, extras),
    (error: unknown) => error instanceof LegacyModerationError && error.statusCode === 409,
  );
}

async function expectBadRequest(action: LegacyModerationAction, db: ReturnType<typeof fixture>, extras: { durationDays?: number | null; reason?: string } = {}) {
  await assert.rejects(
    act(action, db, extras),
    (error: unknown) => error instanceof LegacyModerationError && error.statusCode === 400,
  );
}

async function main() {
  for (const [action, expected] of [["ban", "banned"], ["suspend", "suspended"], ["unban", "active"], ["unsuspend", "active"]] as const) {
    const initial = action === "unban" ? fixture("banned", "ban") : action === "unsuspend" ? fixture("suspended", "suspend") : fixture();
    const { db, result, audit } = await act(action, initial, action === "suspend" ? { durationDays: 7 } : {});
    assert.equal(result.user.status, expected, `${action} returns the expected server status`);
    assert.equal(db.updatedStatus, expected);
    assert.equal(audit.length, 1, `${action} writes one audit event`);
    assert.equal((audit[0] as { action: string }).action, `user_${action}`);
    assert.ok(db.calls.some(({ sql }) => sql === "BEGIN"));
    assert.ok(db.calls.some(({ sql }) => sql === "COMMIT"));
    assert.ok(db.calls.some(({ sql }) => sql === "RELEASE"));
    if (action === "ban" || action === "suspend") {
      assert.equal(result.revokedRefreshTokens, 2);
      assert.ok(db.calls.some(({ sql }) => sql.includes("UPDATE refresh_tokens")));
    } else {
      assert.equal(result.revokedRefreshTokens, 0);
      assert.ok(!db.calls.some(({ sql }) => sql.includes("UPDATE refresh_tokens")));
    }
  }

  const legacyNullSuspension = fixture("suspended", "suspend");
  await expectConflict("suspend", legacyNullSuspension, { durationDays: 7 });
  const liftedNullSuspension = await act("unsuspend", legacyNullSuspension);
  assert.equal(liftedNullSuspension.result.user.status, "active", "NULL legacy deadline remains active until explicitly lifted");

  const legacyNullBanType = fixture("banned", "ban");
  await expectConflict("ban", legacyNullBanType);
  assert.equal((await act("unban", legacyNullBanType)).result.user.status, "active", "NULL legacy ban type still represents an active ban");

  await expectConflict("ban", fixture("banned", "ban"));
  await expectConflict("suspend", fixture("suspended", "suspend"), { durationDays: 7 });
  await expectConflict("unban", fixture());
  await expectConflict("unsuspend", fixture());
  await expectConflict("ban", fixture("suspended", "suspend"));

  await expectBadRequest("ban", fixture(), { reason: "short" });
  await expectBadRequest("suspend", fixture());
  await expectBadRequest("suspend", fixture(), { durationDays: 0 });

  const expiredSuspension = fixture("suspended", "suspend", true);
  assert.equal((await act("suspend", expiredSuspension, { durationDays: 3 })).result.user.status, "suspended", "expired legacy suspension can be replaced with a new suspension");
  assert.ok(expiredSuspension.calls.some(({ sql }) => sql.includes("suspended_until <= NOW()")), "expiry is evaluated using the database clock");

  const deletionQueueUser = fixture("banned", "ban", false, true);
  assert.equal((await act("unban", deletionQueueUser)).result.user.status, "pending_deletion", "lifting a restriction preserves a pending deletion state");
  assert.ok(deletionQueueUser.calls.some(({ sql, values }) => sql.includes("UPDATE users SET status") && values[1] === false), "pending-deletion accounts remain inactive when a restriction is lifted");

  const inconsistent = fixture("active", "ban");
  await expectConflict("ban", inconsistent);

  const rollbackFixture = fixture();
  const auditFailure = new Error("synthetic audit failure");
  await assert.rejects(moderateLegacyUserInTransaction({ connect: async () => rollbackFixture.client }, {
    userId: "synthetic-user", adminId: 7, action: "ban", reason: "Synthetic moderation test reason", durationDays: null,
  }, async () => { throw auditFailure; }), auditFailure);
  assert.ok(rollbackFixture.calls.some(({ sql }) => sql.includes("UPDATE users SET status")), "the route transaction must roll back writes when audit fails");
  assert.ok(rollbackFixture.calls.some(({ sql }) => sql === "ROLLBACK"), "failed audit rolls back the account mutation");
  assert.ok(!rollbackFixture.calls.some(({ sql }) => sql === "COMMIT"));

  const typedInsertFixture = fixture();
  await act("ban", typedInsertFixture);
  const insertSql = typedInsertFixture.calls.find(({ sql }) => sql.includes("INSERT INTO user_moderation"))?.sql ?? "";
  assert.match(insertSql, /WHEN \$2::varchar = 'suspend'/, "the insert comparison pins the reused status parameter to varchar");

  const typedUpdateFixture = fixture("banned", "ban");
  await act("unban", typedUpdateFixture);
  const updateSql = typedUpdateFixture.calls.find(({ sql }) => sql.includes("UPDATE user_moderation"))?.sql ?? "";
  assert.match(updateSql, /WHEN \$1::varchar = 'suspend'/, "the update comparison pins the reused status parameter to varchar");

  const parameterFailureFixture = fixture();
  const postgresTypeError = Object.assign(new Error("inconsistent types deduced for parameter $2"), { code: "42P08" });
  const failingClient = {
    query: async (sql: string, values: unknown[] = []) => {
      if (sql.includes("INSERT INTO user_moderation")) throw postgresTypeError;
      return parameterFailureFixture.client.query(sql, values);
    },
    release: () => parameterFailureFixture.client.release(),
  } as unknown as PoolClient;
  await assert.rejects(moderateLegacyUserInTransaction({ connect: async () => failingClient }, {
    userId: "synthetic-user", adminId: 7, action: "ban", reason: "Synthetic moderation test reason", durationDays: null,
  }, async () => { throw new Error("Audit should not run after a database failure"); }),
  (error: unknown) => error === postgresTypeError);
  assert.ok(parameterFailureFixture.calls.some(({ sql }) => sql === "ROLLBACK"), "SQLSTATE 42P08 rolls back the whole moderation transaction");
  assert.ok(!parameterFailureFixture.calls.some(({ sql }) => sql === "COMMIT"), "a SQLSTATE 42P08 transaction is never committed");

  console.log("legacy moderation action tests passed (4 actions, repeat/conflict handling, NULL legacy restrictions, expiry, refresh revocation, audit failure propagation, SQLSTATE 42P08 typing and rollback)");
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
