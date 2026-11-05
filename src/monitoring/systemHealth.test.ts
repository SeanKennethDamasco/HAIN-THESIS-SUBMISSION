import assert from "node:assert/strict";
import { test } from "node:test";
import { deriveSystemHealth } from "./systemHealth";

test("diagnostics with no active errors can be operational", () => {
  assert.deepEqual(deriveSystemHealth({ diagnosticsAvailable: true, activeErrors: 0, backupWarning: false, performanceWarning: false }), { activeErrors: 0, warningAlerts: 0, criticalAlerts: 0, health: "operational" });
});
test("backup warning is separate from application error count", () => {
  assert.deepEqual(deriveSystemHealth({ diagnosticsAvailable: true, activeErrors: 0, backupWarning: true, performanceWarning: false }), { activeErrors: 0, warningAlerts: 1, criticalAlerts: 0, health: "warning" });
});
test("critical diagnostics yield critical health", () => {
  assert.equal(deriveSystemHealth({ diagnosticsAvailable: true, activeErrors: 2, backupWarning: false, performanceWarning: false }).health, "critical");
});
test("missing diagnostics and query failures remain unknown", () => {
  assert.equal(deriveSystemHealth({ diagnosticsAvailable: false, activeErrors: null, backupWarning: false, performanceWarning: false }).health, "unknown");
});
