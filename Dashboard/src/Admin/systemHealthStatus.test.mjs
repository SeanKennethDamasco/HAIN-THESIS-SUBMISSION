import test from "node:test";
import assert from "node:assert/strict";
import { buildSystemHealth, toDashboardHealth } from "./systemHealthStatus.ts";
import { describeLoginError } from "../components/LoginPage/loginUiModel.ts";

const service = (model, id) => model.services.find((item) => item.id === id);

test("System Health marks omitted pipeline and backup evidence unknown", () => {
  const model = buildSystemHealth({
    generatedAt: "2026-11-05T00:00:00.000Z",
    health: "operational",
    mobile: {},
    system: { dbResponseTimeMs: 30, latestBackup: { status: "completed" } },
    ai: { total7d: 0, failed7d: 0 },
  }, Date.parse("2026-11-05T00:00:00.000Z"));

  assert.equal(service(model, "server").state, "ok");
  assert.equal(service(model, "backups").state, "unknown");
  assert.equal(service(model, "recipes").state, "unknown");
  assert.equal(model.overall, "unknown");
});

test("System Health trusts verification evidence and preserves warning/critical states", () => {
  const base = {
    generatedAt: "2026-11-05T00:00:00.000Z",
    system: { dbResponseTimeMs: 30, backupHealth: { state: "healthy", reason: "Verified." } },
    ai: { total7d: 10, failed7d: 0, p95ResponseMs: 50 },
    pipelines: {
      server: { uptimeSeconds: 3600, moderationPollerEnabled: false },
      recipeImport: { lastRun: { status: "completed", imported: 1 } },
      vectorSync: { pending: 0, failing: 0, oldestPendingAt: null },
      moderation: { pendingPosts: 0, oldestPendingAt: null },
    },
  };

  assert.equal(service(buildSystemHealth(base), "backups").state, "ok");
  assert.equal(service(buildSystemHealth({ ...base, system: { ...base.system, backupHealth: { state: "warning", reason: "Old." } } }), "backups").state, "attention");
  assert.equal(service(buildSystemHealth({ ...base, system: { ...base.system, backupHealth: { state: "critical", reason: "Failed." } } }), "backups").state, "degraded");
});

test("unknown backend health values never render as healthy", () => {
  assert.equal(toDashboardHealth("operational"), "healthy");
  assert.equal(toDashboardHealth("warning"), "warning");
  assert.equal(toDashboardHealth("critical"), "critical");
  for (const value of [undefined, null, "", "ok"]) assert.equal(toDashboardHealth(value), "unknown");
});

test("login errors give safe status-specific feedback", () => {
  assert.equal(describeLoginError({ isAxiosError: true, response: { status: 401, data: { message: "Invalid credentials" } } }).message, "Invalid credentials");
  assert.equal(describeLoginError({ isAxiosError: true, response: { status: 403, data: { message: "Restricted" } } }).title, "Access denied");
  assert.equal(describeLoginError({ isAxiosError: true, response: { status: 429 } }).title, "Too many attempts");
  const serverError = describeLoginError({ isAxiosError: true, response: { status: 500, data: { message: "SQL relation missing" } } });
  assert.equal(serverError.title, "Server problem");
  assert.doesNotMatch(serverError.message, /SQL|relation/i);
});