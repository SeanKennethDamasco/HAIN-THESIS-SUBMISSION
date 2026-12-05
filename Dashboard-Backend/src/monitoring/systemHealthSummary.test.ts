import assert from "node:assert/strict";
import { deriveVerifiedSystemHealth } from "./systemHealthSummary";

assert.equal(deriveVerifiedSystemHealth({
  diagnosticsAvailable: true, activeErrors: 0, backupState: "healthy", performanceWarning: false,
}).health, "operational");
assert.equal(deriveVerifiedSystemHealth({
  diagnosticsAvailable: true, activeErrors: 0, backupState: "unknown", performanceWarning: false,
}).health, "unknown");
assert.equal(deriveVerifiedSystemHealth({
  diagnosticsAvailable: true, activeErrors: 0, backupState: "critical", performanceWarning: false,
}).health, "critical");
assert.equal(deriveVerifiedSystemHealth({
  diagnosticsAvailable: true, activeErrors: 2, backupState: "unknown", performanceWarning: false,
}).health, "critical");
assert.equal(deriveVerifiedSystemHealth({
  diagnosticsAvailable: false, activeErrors: null, backupState: "healthy", performanceWarning: false,
}).health, "unknown");
assert.equal(deriveVerifiedSystemHealth({
  diagnosticsAvailable: true, activeErrors: 0, backupState: "unknown", performanceWarning: true,
}).health, "warning");
console.log("Verified system health tests passed.");