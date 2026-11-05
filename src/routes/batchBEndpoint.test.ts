import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { test } from "node:test";

const Module = require("node:module");
const originalLoad = Module._load;
const state = { backups: [{ backup_id: 7, status: "completed" }], queries: [] as string[], lastLoginAt: null as string | null };
const pool = {
  query: async (sql: string, params: unknown[] = []) => {
    state.queries.push(sql);
    if (sql.includes("information_schema.columns")) return { rows: [{ column_name: "user_id" }, { column_name: "created_at" }] };
    if (sql.includes("FROM users") && sql.includes("last_login_at")) return { rows: [{ user_id: params[0], last_login_at: state.lastLoginAt, email: "synthetic@example.invalid", display_name: "Synthetic" }], rowCount: 1 };
    if (sql.includes("FROM posts")) return { rows: [], rowCount: 0 };
    if (sql.includes("INSERT INTO system_backups")) throw new Error("Unexpected backup insert in HTTP test");
    throw new Error(`Unexpected SQL in test: ${sql}`);
  },
};

Module._load = function(request: string, parent: unknown, isMain: boolean) {
  if (request === "../db/neon") return { __esModule: true, default: pool };
  if (request === "../middleware/verifyToken") return { verifyToken: (req: any, res: any, next: any) => {
    const role = req.headers["x-test-role"];
    if (!role) { res.status(401).json({ message: "Unauthorized" }); return; }
    if (role) req.user = { id: 9, role };
    next();
  } };
  return originalLoad.call(this, request, parent, isMain);
};

const settingsRouter = require("./settings").default;
const usersRouter = require("./users").default;
const app = express();
app.use(express.json());
app.use("/api/settings", settingsRouter);
app.use("/api/users", usersRouter);
const server = http.createServer(app);
const ready = new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const request = async (path: string, role?: string, method = "GET") => {
  await ready;
  const address = server.address() as import("node:net").AddressInfo;
  return fetch(`http://127.0.0.1:${address.port}${path}`, { method, headers: role ? { "x-test-role": role } : {} });
};

test("backup endpoint rejects unauthorized users and leaves history unchanged", async () => {
  const before = structuredClone(state.backups);
  assert.equal((await request("/api/settings/backup-now", undefined, "POST")).status, 401);
  assert.equal((await request("/api/settings/backup-now", "admin", "POST")).status, 403);
  const response = await request("/api/settings/backup-now", "super_admin", "POST");
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "BACKUP_EXECUTION_UNAVAILABLE");
  assert.deepEqual(state.backups, before);
  assert.equal(state.queries.filter((sql) => sql.includes("INSERT INTO system_backups")).length, 0);
});

test("profile endpoint enforces authorization and serializes last login without unrelated fields", async () => {
  assert.equal((await request("/api/users/u-1/profile")).status, 401);
  assert.equal((await request("/api/users/u-1/profile", "moderator")).status, 403);
  const response = await request("/api/users/u-1/profile", "admin");
  assert.equal(response.status, 200);
  const body = await response.json() as any;
  assert.equal(body.user.last_login_at, null);
  assert.equal(body.user.email, "synthetic@example.invalid");
  assert.equal("password_hash" in body.user, false);
  assert.equal("refresh_token" in body.user, false);
  state.lastLoginAt = "2026-10-30T12:34:56.000Z";
  const withTimestamp = await (await request("/api/users/u-1/profile", "admin")).json() as any;
  assert.equal(withTimestamp.user.last_login_at, state.lastLoginAt);
});

test("startup configuration cannot invoke the moderation poller in the test harness", () => {
  const { getAutomationSetting } = require("../moderation/automationConfig");
  for (const setting of [undefined, "false", "no", "1"]) assert.notEqual(getAutomationSetting(setting), "enabled");
  assert.equal(getAutomationSetting("true"), "enabled");
  assert.equal(state.queries.some((sql) => /UPDATE (posts|users)|INSERT INTO (posts|user_moderation)/i.test(sql)), false);
});

test.after(async () => {
  Module._load = originalLoad;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});
