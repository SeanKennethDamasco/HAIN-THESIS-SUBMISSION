// Real Express routes + real audit/moderation services, with a strict in-memory SQL fixture.
// No Neon module, production startup, provider client, or environment file is loaded.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express, { type Request, type Response, type NextFunction } from "express";

const USER = "00000000-0000-4000-8000-000000000001";
const REPORT = "00000000-0000-4000-8000-000000000002";
const NOW = Date.parse("2026-11-04T12:00:00Z");
const DAY = 86400000;
function fixture(status = "active", age = 1) {
  return {
    user: { user_id: USER, status, is_active: status === "active", deleted_at: null as string | null,
      deletion_requested_at: status === "pending_deletion" ? new Date(NOW - age * DAY).toISOString() : null as string | null },
    moderation: null as null | { id: number; status: string; suspended_until: string | null },
    revoked: 0,
    flag: { id: "1", status: "pending", content_type: "username", content_id: USER, content_text: null, matched_words: ["fixture"] },
    report: { report_id: REPORT, report_type: "post", status: "pending", target_id: USER, target_owner_user_id: USER, resolution: null as string | null },
    audits: [] as Array<{ action: string; description: string; metadata: Record<string, unknown> }>,
    actions: [] as Record<string, unknown>[], notifications: [] as string[],
  };
}
let state = fixture();
let statements: string[] = [];
let failAudit: string | null = null;
let failWrite = false;
let failConnect = false;
let missingUser = false;
// Serial transaction scheduling emulates competing actions on the same locked records.
// Actual PostgreSQL locking, constraints and rollback still need a real DB test.
let tail = Promise.resolve();
let enteredTransaction: (() => void) | null = null;
const pool = {
  query: async () => { throw new Error("Unexpected query outside a transaction"); },
  connect: async () => {
    if (failConnect) throw new Error("synthetic connection failure");
    let working = state;
    let unlock: (() => void) | undefined;
    return {
      query: async (source: string, values: unknown[] = []) => {
        const sql = source.replace(/\s+/g, " ").trim();
        statements.push(sql);
        const rows = (data: unknown[]) => ({ rows: structuredClone(data), rowCount: data.length });
        if (sql === "BEGIN") {
          const previous = tail;
          tail = new Promise<void>((resolve) => { unlock = resolve; });
          await previous;
          working = structuredClone(state);
          enteredTransaction?.(); enteredTransaction = null;
          return rows([]);
        }
        if (sql === "COMMIT") { state = working; unlock?.(); unlock = undefined; return rows([]); }
        if (sql === "ROLLBACK") { unlock?.(); unlock = undefined; return rows([]); }
        if (sql.includes("FROM users WHERE user_id = $1 FOR UPDATE")) return rows(missingUser ? [] : [working.user]);
        if (sql.startsWith("SELECT") && sql.includes("FROM user_moderation")) {
          const m = working.moderation;
          return rows(m ? [{ ...m, suspension_expired: m.suspended_until !== null && Date.parse(m.suspended_until) <= NOW }] : []);
        }
        if (sql.startsWith("UPDATE users SET status = 'active'")) {
          assert.match(sql, /deletion_requested_at <= clock_timestamp\(\)/);
          assert.match(sql, /deletion_requested_at > clock_timestamp\(\) - INTERVAL '30 days'/);
          const date = working.user.deletion_requested_at;
          if (!date || Date.parse(date) > NOW || Date.parse(date) <= NOW - 30 * DAY) return rows([]);
          if (failWrite) throw new Error("synthetic write failure");
          Object.assign(working.user, { status: "active", is_active: true, deletion_requested_at: null });
          return rows([working.user]);
        }
        if (sql.startsWith("UPDATE users SET status = $1")) {
          Object.assign(working.user, { status: values[0], is_active: values[1] });
          return rows([working.user]);
        }
        if (sql.startsWith("INSERT INTO user_moderation") || sql.startsWith("UPDATE user_moderation")) {
          const insert = sql.startsWith("INSERT");
          const action = String(values[insert ? 1 : 0]);
          const days = Number(values[insert ? 3 : 2]);
          working.moderation = { id: 1, status: action, suspended_until: action === "suspend" ? new Date(NOW + days * DAY).toISOString() : null };
          return rows([]);
        }
        if (sql.startsWith("UPDATE refresh_tokens")) {
          if (failWrite) throw new Error("synthetic token revocation failure");
          const count = 2 - working.revoked; working.revoked = 2;
          return { rows: [], rowCount: count };
        }
        if (sql.startsWith("INSERT INTO audit_logs")) {
          if (values[2] === failAudit) throw new Error("synthetic audit failure");
          working.audits.push({ action: String(values[2]), description: String(values[5]), metadata: JSON.parse(String(values[6])) });
          return rows([]);
        }
        if (sql.startsWith("UPDATE flagged_content")) {
          if (working.flag.status !== "pending") return rows([]);
          working.flag.status = "resolved"; return rows([working.flag]);
        }
        if (sql.startsWith("SELECT * FROM reports")) return rows([working.report]);
        if (sql.startsWith("INSERT INTO report_actions")) { working.actions.push(JSON.parse(String(values[3]))); return rows([]); }
        if (sql.startsWith("UPDATE reports")) {
          Object.assign(working.report, { resolution: values[1], status: values[4] }); return rows([working.report]);
        }
        if (sql.includes("to_regclass('public.report_user_notifications')")) return rows([{ table_name: "report_user_notifications" }]);
        if (sql.startsWith("INSERT INTO report_user_notifications")) { working.notifications.push(String(values[5])); return rows([]); }
        throw new Error(`Unexpected fixture SQL: ${sql}`);
      },
      release: () => { unlock?.(); statements.push("RELEASE"); },
    };
  },
};

function stub(path: string, exports: unknown) {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule;
}
stub("../db/neon", { __esModule: true, default: pool });
stub("../middleware/verifyToken", { verifyToken: (req: Request, res: Response, next: NextFunction) => {
  const role = req.header("x-test-role");
  if (!role) { res.status(401).json({ message: "Authentication required" }); return; }
  Object.assign(req, { user: { id: 7, role } }); next();
} });
stub("../moderation/classifyContent", { classifyContent: () => { throw new Error("AI is forbidden in this test"); } });
let server: Server;
let base: string;
before(async () => {
  const app = express(); app.use(express.json());
  app.use("/users", require("./users").default);
  app.use("/moderation", require("./moderation").default);
  app.use("/reports", require("./reports").default);
  app.use((_error: unknown, _req: Request, res: Response, _next: NextFunction) => res.status(500).json({ message: "Server error" }));
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
function reset(status = "active", age = 1) {
  state = fixture(status, age); statements = []; failAudit = null; failWrite = false; failConnect = false; missingUser = false;
}
async function request(path: string, body: unknown = {}, role: string | null = "admin", method = "PATCH") {
  const response = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(role ? { "x-test-role": role } : {}) }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() as any };
}
const restore = () => request(`/users/${USER}/restore`);
const scan = (role: string | null = "admin", resolution = "action_taken") => request("/moderation/queue/1/resolve", { resolution }, role, "POST");
const resolveReport = (resolution: string, role: string | null = "admin", scope: string | undefined = "account") => request(`/reports/${REPORT}/resolve`, {
  resolution, resolution_notes: "Synthetic moderation case reason", ...(scope ? { sanction_scope: scope } : {}),
  ...(["temporary_suspend_posting", "restrict_profile"].includes(resolution) ? { durationDays: 7 } : {}),
}, role);

test("restoration commits consistent user and audit, preserving prior lifted history", async () => {
  reset("pending_deletion"); state.moderation = { id: 1, status: "unban", suspended_until: null };
  const result = await restore(); assert.equal(result.status, 200);
  assert.equal(result.body.user.is_active, true); assert.equal(state.user.status, "active");
  assert.equal(state.user.deletion_requested_at, null); assert.equal(state.moderation.status, "unban");
  assert.equal(state.audits[0].action, "restore_account"); assert.equal(state.audits[0].metadata.previousStatus, "pending_deletion");
  assert.equal(state.revoked, 0); assert.equal((await restore()).status, 409);
});
for (const [age, expected] of [[0, 200], [30 - 1 / DAY, 200], [30, 409], [31, 409], [-1, 409]]) {
  test(`restoration grace boundary at ${age} days (mocked DB clock)`, async () => {
    reset("pending_deletion", age); const before = structuredClone(state);
    assert.equal((await restore()).status, expected);
    if (expected !== 200) assert.deepEqual(state, before);
  });
}
for (const status of ["active", "inactive", "banned", "suspended", "archived"]) {
  test(`restoration rejects ${status}, even with a deletion timestamp`, async () => {
    reset(status); state.user.deletion_requested_at = new Date(NOW - DAY).toISOString();
    const before = structuredClone(state); assert.equal((await restore()).status, 409); assert.deepEqual(state, before);
  });
}
test("restoration rejects missing request, deleted/missing user and outstanding mirror sanctions", async () => {
  reset("pending_deletion"); state.user.deletion_requested_at = null; assert.equal((await restore()).status, 409);
  reset("pending_deletion"); state.user.deleted_at = new Date(NOW).toISOString(); assert.equal((await restore()).status, 404);
  reset("pending_deletion"); missingUser = true; assert.equal((await restore()).status, 404);
  for (const status of ["ban", "suspend"]) {
    reset("pending_deletion"); state.moderation = { id: 1, status, suspended_until: null };
    assert.equal((await restore()).status, 409); assert.equal(state.user.status, "pending_deletion");
  }
});
test("restoration audit/write failures roll back, and connection failure returns an error", async () => {
  for (const failure of ["audit", "write", "connection"]) {
    reset("pending_deletion"); const before = structuredClone(state);
    failAudit = failure === "audit" ? "restore_account" : null; failWrite = failure === "write"; failConnect = failure === "connection";
    assert.equal((await restore()).status, 500); assert.deepEqual(state, before);
    if (failure !== "connection") assert.ok(statements.includes("ROLLBACK"));
  }
});
test("restoration authorization uses the real role middleware", async () => {
  for (const [role, expected] of [[null, 401], ["moderator", 403], ["viewer", 403], ["super_admin", 200]] as const) {
    reset("pending_deletion"); assert.equal((await request(`/users/${USER}/restore`, {}, role)).status, expected);
    if (expected !== 200) assert.equal(statements.length, 0);
  }
});
test("scanner suspension revokes tokens and commits both audits with the flag", async () => {
  reset(); assert.equal((await scan()).status, 200);
  assert.equal(state.user.status, "suspended"); assert.equal(state.user.is_active, false); assert.equal(state.revoked, 2);
  assert.equal(state.moderation?.suspended_until, new Date(NOW + 7 * DAY).toISOString());
  assert.deepEqual(state.audits.map(a => a.action), ["user_suspend", "flag_action_taken"]);
  assert.equal(state.audits[0].metadata.flagId, "1"); assert.equal(state.flag.status, "resolved");
  assert.equal((await scan()).status, 404);
});
for (const status of ["banned", "suspended"]) {
  test(`scanner cannot replace an existing ${status} restriction`, async () => {
    reset(status); state.moderation = { id: 1, status: status === "banned" ? "ban" : "suspend", suspended_until: null };
    const before = structuredClone(state); assert.equal((await scan()).status, 409); assert.deepEqual(state, before);
  });
}
test("scanner checks admin role while moderators can still clear false positives", async () => {
  reset(); assert.equal((await scan(null)).status, 401);
  assert.equal((await scan("moderator")).status, 403); assert.equal(state.flag.status, "pending");
  assert.equal((await scan("moderator", "cleared")).status, 200); assert.equal(state.user.status, "active");
});
test("scanner token or either audit failure rolls back the entire review", async () => {
  for (const failure of ["user_suspend", "flag_action_taken", "tokens"]) {
    reset(); const before = structuredClone(state); failAudit = failure; failWrite = failure === "tokens";
    assert.equal((await scan()).status, 500); assert.deepEqual(state, before); assert.ok(statements.includes("ROLLBACK"));
  }
});
test("concurrent ban wins before scanner suspension (emulated transaction locks)", async () => {
  reset(); const entered = new Promise<void>((resolve) => { enteredTransaction = resolve; });
  const ban = request(`/users/${USER}/moderate`, { action: "ban", reason: "Synthetic concurrent ban" }, "admin", "POST");
  await entered; const scanner = scan();
  assert.equal((await ban).status, 200); assert.equal((await scanner).status, 409);
  assert.equal(state.user.status, "banned"); assert.equal(state.flag.status, "pending"); assert.equal(state.audits.length, 1);
});
for (const [type, resolution, status] of [
  ["post", "temporary_suspend_posting", "suspended"], ["post", "permanent_ban_posting", "banned"],
  ["comment", "ban_user_from_commenting", "banned"], ["user", "restrict_profile", "suspended"], ["user", "ban_user", "banned"],
]) {
  test(`report ${resolution} explicitly confirms an account-wide ${status} state`, async () => {
    reset(); state.report.report_type = type;
    assert.equal((await resolveReport(resolution, "moderator")).status, 403); assert.equal(statements.length, 0);
    assert.equal((await resolveReport(resolution, "admin", "")).status, 400); assert.equal(statements.length, 0);
    const result = await resolveReport(resolution);
    assert.equal(result.status, 200); assert.equal(state.user.status, status); assert.equal(state.revoked, 2);
    assert.equal(result.body.accountRestriction.scope, "account"); assert.equal(result.body.accountRestriction.status, status);
    assert.deepEqual(state.actions[0].account_restriction, result.body.accountRestriction);
    assert.match(state.audits[1].description, /account (ban|suspension)/);
    assert.match(state.notifications[0], /account (ban|suspension)/);
    assert.equal(state.report.resolution, resolution, "retain the existing schema identifier");
    assert.equal((await resolveReport(resolution)).status, 409); assert.equal(state.actions.length, 1);
  });
}
test("report sanction conflict and late audit failure preserve the open report and account", async () => {
  reset("banned"); state.moderation = { id: 1, status: "ban", suspended_until: null };
  let before = structuredClone(state);
  assert.equal((await resolveReport("temporary_suspend_posting")).status, 409); assert.deepEqual(state, before);
  for (const action of ["user_ban", "resolve_report"]) {
    reset(); before = structuredClone(state); failAudit = action;
    assert.equal((await resolveReport("permanent_ban_posting")).status, 500); assert.deepEqual(state, before);
    assert.ok(statements.includes("ROLLBACK"));
  }
});
test("report dismissal still works for moderators; unauthenticated/invalid sanctions fail", async () => {
  reset(); assert.equal((await resolveReport("dismissed", null, "")).status, 401);
  assert.equal((await resolveReport("dismissed", "moderator", "")).status, 200);
  assert.equal(state.user.status, "active"); assert.equal(state.revoked, 0); assert.equal(state.report.status, "dismissed");
  reset(); state.report.report_type = "recipe";
  assert.equal((await resolveReport("permanent_ban_posting")).status, 400); assert.equal(state.user.status, "active");
});
test("concurrent restoration requests succeed once (emulated transaction locks)", async () => {
  reset("pending_deletion"); const results = await Promise.all([restore(), restore()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]); assert.equal(state.audits.length, 1);
});
test("a concurrent newer sanction prevents restoration (emulated transaction locks)", async () => {
  reset("pending_deletion"); const entered = new Promise<void>((resolve) => { enteredTransaction = resolve; });
  const ban = request(`/users/${USER}/moderate`, { action: "ban", reason: "Synthetic newer restriction" }, "admin", "POST");
  await entered; const restoration = restore();
  assert.equal((await ban).status, 200); assert.equal((await restoration).status, 409);
  assert.equal(state.user.status, "banned"); assert.notEqual(state.user.deletion_requested_at, null);
});
